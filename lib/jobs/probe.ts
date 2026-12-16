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
export type ProbeProvider = (typeof PROBE_PROVIDERS)[number];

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
};

/** Board names to try for one company: the guess first, then the plain and hyphenated company name. */
export function slugVariants(c: Candidate): string[] {
  const words = c.company.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const list = [c.slug.toLowerCase(), words.replace(/ /g, ""), words.replace(/ /g, "-")].filter(Boolean);
  return [...new Set(list)];
}

/** The status a failed fetch carries: lib/jobs/http.ts words every refusal as "HTTP 404 (host)". */
export function statusOf(message: string): number | null {
  const m = message.match(/^HTTP (\d{3})\b/);
  return m ? Number(m[1]) : null;
}

export async function probeOne(provider: ProbeProvider, slug: string, get: JsonGetter): Promise<Attempt> {
  const base = { provider, slug, status: null, jobs: 0, india: 0, feedCompany: null, samples: [], error: null };
  try {
    // No company name is passed, so the feed's own name shows when it has one.
    const jobs = await PROVIDERS[provider].read({ provider, board: slug }, get);
    if (jobs.length === 0) return { ...base, outcome: "empty" };
    const india = jobs.filter((j) => j.countryCode === "IN");
    const shown = [...india, ...jobs.filter((j) => j.countryCode !== "IN")].slice(0, 2);
    return {
      ...base,
      outcome: "found",
      jobs: jobs.length,
      india: india.length,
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
  opts: { get: JsonGetter; budgetMs: number; concurrency?: number; clock?: () => number }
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
      for (const slug of slugVariants(c)) {
        const batch = await Promise.all(PROBE_PROVIDERS.map((p) => probeOne(p, slug, opts.get)));
        attempts.push(...batch);
        if (batch.some((a) => a.outcome === "found")) break;
        if (clock() - started >= opts.budgetMs) break;
      }
      results[i] = { company: c.company, attempts, checked: true };
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, opts.concurrency ?? 8) }, worker));
  return { results, elapsedMs: clock() - started };
}

/** Space the found jobs would take, from the average row already stored. Falls back to a guess when the table is empty. */
export const GUESSED_BYTES_PER_JOB = 8 * 1024;
export function estimateBytes(jobs: number, storage: { jobsRows: number; jobsBytes: number }): { bytes: number; measured: boolean } {
  if (storage.jobsRows >= 100) return { bytes: Math.round((storage.jobsBytes / storage.jobsRows) * jobs), measured: true };
  return { bytes: jobs * GUESSED_BYTES_PER_JOB, measured: false };
}

/** The real run: short time limits and no retry, so 55 companies at three providers fit in one function call. */
export function runProbe(candidates: Candidate[], opts: { budgetMs: number; hardStopMs: number }) {
  return probeCandidates(candidates, {
    get: makeJsonGetter({ timeoutMs: 8000, retries: 0, deadline: Date.now() + opts.hardStopMs }),
    budgetMs: opts.budgetMs,
    concurrency: 8,
  });
}
