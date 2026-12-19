import { countActiveJobs, finishSourceRun, removeUnseenJobs, startSourceRun, upsertJobs } from "../jobs-db";
import { normalizeJob } from "./normalize";
import type { DisplayPolicy, IngestSummary, RawJob, ReadJobs } from "./types";

/**
 * Whether it is safe to remove the jobs a run did not see. A source whose fetch failed removes
 * nothing, and neither does one whose list dropped by more than half or came back empty: that
 * is far more often a broken feed than every job closing at once. Jobs left behind still end on
 * their own 30 days after they were last listed.
 */
export function removalAllowed(previousActive: number, fetched: number): boolean {
  if (previousActive === 0) return true;
  if (fetched === 0) return false;
  return fetched >= previousActive / 2;
}

/**
 * One ingestion run for one source (see lib/jobs/types.ts): fetch, clean, save or update,
 * then remove what the source no longer lists, with a source-run row written either way.
 * Never throws for a bad feed; the failure is recorded on the run.
 */
export async function ingestFeed(opts: {
  source: string;
  policy: DisplayPolicy;
  fetchJobs: () => Promise<RawJob[]>;
  now?: Date;
}): Promise<IngestSummary> {
  const now = opts.now ?? new Date();
  const runId = await startSourceRun(opts.source, now);

  let raw: RawJob[];
  try {
    raw = await opts.fetchJobs();
  } catch (err) {
    const error = `fetch failed: ${err instanceof Error ? err.message : String(err)}`.slice(0, 500);
    await finishSourceRun(runId, { fetched: 0, inserted: 0, updated: 0, removed: 0, error });
    return { source: opts.source, runId, fetched: 0, inserted: 0, updated: 0, removed: 0, error };
  }

  try {
    const jobs = raw.map((r) => normalizeJob(r, opts.policy)).filter((j): j is NonNullable<typeof j> => j !== null);
    const previousActive = await countActiveJobs(opts.source);
    const { inserted, updated, skipped } = await upsertJobs(opts.source, jobs, now);

    let removed = 0;
    let error: string | null = null;
    if ((raw as ReadJobs).incomplete) {
      // The reader stopped at its page limit: the jobs it did not reach are not closed.
      error = `removal skipped: the feed was cut at its page limit (${jobs.length} read)`;
    } else if (skipped > 0) {
      error = `removal skipped: ${skipped} jobs could not be saved`;
    } else if (removalAllowed(previousActive, jobs.length)) {
      removed = await removeUnseenJobs(opts.source, now);
    } else {
      error = `removal skipped: ${jobs.length} listed, ${previousActive} were showing`;
    }
    await finishSourceRun(runId, { fetched: jobs.length, inserted, updated, removed, error });
    return { source: opts.source, runId, fetched: jobs.length, inserted, updated, removed, error };
  } catch (err) {
    const error = `save failed: ${err instanceof Error ? err.message : String(err)}`.slice(0, 500);
    await finishSourceRun(runId, { fetched: raw.length, inserted: 0, updated: 0, removed: 0, error });
    return { source: opts.source, runId, fetched: raw.length, inserted: 0, updated: 0, removed: 0, error };
  }
}
