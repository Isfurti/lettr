import type { Candidate } from "./candidates-india";
import { makeJsonGetter, type JsonGetter } from "./http";
import { PROVIDERS } from "./sources";

/**
 * A read-only check of which company board names really exist. It never touches the database:
 * it asks each provider's public feed for a company name and counts what comes back, so the owner
 * can see which guessed names work before any of them is added to BOARDS.
 */

/** Providers that publish one public feed per company and need no key. */
export const PROBE_PROVIDERS = ["greenhouse", "lever", "ashby"] as const;
/** The three tried for a guessed name, plus the two a search can point at directly. */
export type ProbeProvider = (typeof PROBE_PROVIDERS)[number] | "smartrecruiters" | "workable";

export type Outcome = "found" | "empty" | "not_found" | "error";

export type Attempt = {
  provider: ProbeProvider;
  slug: string;
  outcome: Outcome;
  /** HTTP status when the feed refused, else null. */
  status: number | null;
  jobs: number;
  /** Jobs whose location reads as India. */
  india: number;
  /** Jobs whose location reads as the United States. */
  us: number;
  /** The company name the feed gave, or a guess from the board name (Lever and Ashby feeds have no company name). */
  feedCompany: string | null;
  samples: { title: string; location: string }[];
  error: string | null;
};

export type CandidateResult = {
  company: string;
  attempts: Attempt[];
  /** False when the time budget ran out before this company was tried. */
  checked: boolean;
  /** True when the time budget ran out after some names were tried and before the rest. */
  cutOff?: boolean;
};

/** Board names to try for one company: the guess first, then the plain and hyphenated company name. A named provider means one exact name. */
export function slugVariants(c: Candidate): string[] {
  if (c.provider) return [c.slug];
  const words = c.company.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const list = [c.slug.toLowerCase(), words.replace(/ /g, ""), words.replace(/ /g, "-")].filter(Boolean);
  return [...new Set(list)];
}

/** The status a failed fetch carries: lib/jobs/http.ts words every refusal as "HTTP 404 (host)". */
export function statusOf(message: string): number | null {
  const m = message.match(/^HTTP (\d{3})\b/);
  return m ? Number(m[1]) : null;
}

export type Region = "IN" | "US";

/** `region` only decides which jobs are shown first as samples; both counts are always filled. */
export async function probeOne(provider: ProbeProvider, slug: string, get: JsonGetter, region: Region = "IN"): Promise<Attempt> {
  const base = { provider, slug, status: null, jobs: 0, india: 0, us: 0, feedCompany: null, samples: [], error: null };
  try {
    // No company name is passed, so the feed's own name shows when it has one.
    const jobs = await PROVIDERS[provider].read({ provider, board: slug }, get);
    if (jobs.length === 0) return { ...base, outcome: "empty" };
    const india = jobs.filter((j) => j.countryCode === "IN");
    const us = jobs.filter((j) => j.countryCode === "US");
    const first = region === "US" ? us : india;
    const firstSet = new Set(first);
    const shown = [...first.slice(0, 2), ...jobs.filter((j) => !firstSet.has(j)).slice(0, 2)].slice(0, 2);
    return {
      ...base,
      outcome: "found",
      jobs: jobs.length,
      india: india.length,
      us: us.length,
      feedCompany: jobs[0].companyName || null,
      samples: shown.map((j) => ({ title: j.title, location: j.locationText ?? "" })),
    };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    const status = statusOf(error);
    return { ...base, outcome: status === 404 ? "not_found" : "error", status, error };
  }
}

/**
 * Tries every candidate. For one company the variants are tried in order, each at all three providers,
 * and trying stops after the first variant that has a feed with jobs (so an exact match is shown at every
 * provider that has it, and nothing else is tried). Stops starting companies once the budget is used.
 */
export async function probeCandidates(
  candidates: Candidate[],
  opts: { get: JsonGetter; budgetMs: number; concurrency?: number; clock?: () => number; region?: Region }
): Promise<{ results: CandidateResult[]; elapsedMs: number }> {
  const clock = opts.clock ?? Date.now;
  const started = clock();
  const results: CandidateResult[] = new Array(candidates.length);
  let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= candidates.length) return;
      const c = candidates[i];
      if (clock() - started >= opts.budgetMs) {
        results[i] = { company: c.company, attempts: [], checked: false };
        continue;
      }
      const attempts: Attempt[] = [];
      const variants = slugVariants(c);
      const providers: readonly ProbeProvider[] = c.provider ? [c.provider] : PROBE_PROVIDERS;
      let cutOff = false;
      for (const [n, slug] of variants.entries()) {
        const batch = await Promise.all(providers.map((p) => probeOne(p, slug, opts.get, opts.region)));
        attempts.push(...batch);
        if (batch.some((a) => a.outcome === "found")) break;
        if (n < variants.length - 1 && clock() - started >= opts.budgetMs) {
          cutOff = true;
          break;
        }
      }
      results[i] = { company: c.company, attempts, checked: true, cutOff };
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, opts.concurrency ?? 8) }, worker));
  return { results, elapsedMs: clock() - started };
}

/**
 * A rough space figure: the found jobs times the larger of 8 KB and the average stored row (which includes
 * indexes). The larger one, because new Greenhouse jobs arrive with their full description while stored rows
 * may have had theirs blanked after expiry.
 */
export const GUESSED_BYTES_PER_JOB = 8 * 1024;
export function estimateBytes(jobs: number, storage: { jobsRows: number; jobsBytes: number }): { bytes: number; perJob: number } {
  const average = storage.jobsRows >= 100 ? storage.jobsBytes / storage.jobsRows : 0;
  const perJob = Math.max(average, GUESSED_BYTES_PER_JOB);
  return { bytes: Math.round(perJob * jobs), perJob: Math.round(perJob) };
}

const hitsOf = (r: CandidateResult) => r.attempts.filter((a) => a.outcome === "found");

/** The groups the page shows. A failure or a cut-off is never filed under "found nothing". */
export function summarize(results: CandidateResult[]) {
  const withHits = results.filter((r) => hitsOf(r).length > 0);
  const notChecked = results.filter((r) => !r.checked);
  const rest = results.filter((r) => r.checked && hitsOf(r).length === 0);
  const couldNot = rest.filter((r) => r.cutOff || r.attempts.some((a) => a.outcome === "error"));
  const emptyOnly = rest.filter((r) => !couldNot.includes(r) && r.attempts.some((a) => a.outcome === "empty"));
  const nothing = rest.filter((r) => !couldNot.includes(r) && !emptyOnly.includes(r));
  // A company at two providers is counted once, from the provider with more jobs.
  const best = withHits.map((r) => hitsOf(r).reduce((a, b) => (b.jobs > a.jobs ? b : a)));
  return {
    withHits,
    notChecked,
    couldNot,
    emptyOnly,
    nothing,
    totalJobs: best.reduce((n, a) => n + a.jobs, 0),
    indiaJobs: best.reduce((n, a) => n + a.india, 0),
    usJobs: best.reduce((n, a) => n + a.us, 0),
  };
}

/** The real run: short time limits and no retry, so about 45 companies fit in one function call. */
export function runProbe(candidates: Candidate[], opts: { budgetMs: number; hardStopMs: number; region?: Region }) {
  return probeCandidates(candidates, {
    get: makeJsonGetter({ timeoutMs: 12_000, retries: 0, deadline: Date.now() + opts.hardStopMs }),
    budgetMs: opts.budgetMs,
    concurrency: 8,
    region: opts.region,
  });
}
