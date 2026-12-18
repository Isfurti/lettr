/**
 * What a source reader hands to the shared ingestion steps (lib/jobs/ingest.ts).
 *
 * A "source" is one company board at one provider, written `provider:board`
 * (for example `greenhouse:acme`). Removal of missing jobs and the failed-fetch
 * guard work per source, so one broken board never touches another board's jobs.
 * `sourceJobId` must be unique within the provider (readers prefix it with the
 * board name when the provider's ids are only unique per board).
 */
export type RawJob = {
  sourceJobId: string;
  companyName: string;
  title: string;
  locationText?: string | null;
  /** ISO 3166-1 alpha-2, when the source states it. */
  countryCode?: string | null;
  remote?: boolean;
  salaryMin?: number | null;
  salaryMax?: number | null;
  /** ISO 4217 code. */
  currency?: string | null;
  /** Plain text or HTML. */
  description?: string | null;
  applyUrl: string;
};

/** A source that may only show a short excerpt never renders a job in full. */
export type DisplayPolicy = "full" | "excerpt";

export type NormalizedJob = {
  sourceJobId: string;
  companyName: string;
  title: string;
  locationText: string | null;
  countryCode: string | null;
  remote: boolean;
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
  descriptionText: string | null;
  display: DisplayPolicy;
  applyUrl: string;
  dedupeKey: string;
  skillTokens: string[];
  /** How the job is worked, read from its text; null when the text does not say. */
  workMode: import("./classify").WorkMode | null;
  /** Full-time, part-time, contract or internship, read from its text; null when the text does not say. */
  jobType: import("./classify").JobType | null;
  /** How much experience it asks for, read from its text; null when the text does not say. */
  experienceLevel: import("./classify").ExperienceLevel | null;
  /** Hash of everything shown or matched on, so an unchanged job is only touched, not rewritten. */
  contentHash: string;
  /** A scam pattern matched: the job is stored hidden. */
  scamReason: string | null;
};

export type IngestSummary = {
  source: string;
  runId: number;
  fetched: number;
  inserted: number;
  updated: number;
  removed: number;
  /** Fetch failed, or the run left a note (for example removal skipped). */
  error: string | null;
};

/** One company board (or one aggregator feed) at a provider. */
export type Board = {
  provider: string;
  /** The company's token at the provider, or "feed" for an aggregator's single feed. */
  board: string;
  /** Company name to show when the feed does not give one. */
  company?: string;
};

/** A list a reader could not read to the end (it hit its page limit). Removal is skipped for such a run. */
export type ReadJobs = RawJob[] & { incomplete?: boolean };
export function markIncomplete(jobs: RawJob[], incomplete: boolean): RawJob[] {
  if (incomplete) (jobs as ReadJobs).incomplete = true;
  return jobs;
}

/** Reads one board. `get` fetches and parses JSON, so tests pass saved feeds instead of the network. */
export type SourceReader = (board: Board, get: import("./http").JsonGetter) => Promise<RawJob[]>;
