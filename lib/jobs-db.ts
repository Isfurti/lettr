import { randomUUID } from "node:crypto";
import pool, { ensureSchema } from "./db";
import { makeSlug } from "./jobs/normalize";
import type { NormalizedJob } from "./jobs/types";

/**
 * Database access for the job feed. Departs from the one-file rule in
 * lib/db.ts on purpose (approved in the release 1 spec): it imports the same
 * pool and runs the same schema check, so there is still one database layer.
 */

/** A job a source still lists stays for 30 days after it was last seen. */
export const JOB_LIFETIME_DAYS = 30;
const UPSERT_CHUNK = 100;

export async function startSourceRun(source: string, now: Date): Promise<number> {
  await ensureSchema();
  const r = await pool.query("INSERT INTO job_source_runs (source, started_at) VALUES ($1, $2) RETURNING id", [source, now]);
  return Number(r.rows[0].id);
}

export async function finishSourceRun(
  id: number,
  stats: { fetched: number; inserted: number; updated: number; removed: number; error: string | null }
): Promise<void> {
  await pool.query(
    "UPDATE job_source_runs SET finished_at = now(), fetched = $2, inserted = $3, updated = $4, removed = $5, error = $6 WHERE id = $1",
    [id, stats.fetched, stats.inserted, stats.updated, stats.removed, stats.error]
  );
}

/** Jobs of this source that are showing now (hidden ones are not counted). */
export async function countActiveJobs(source: string): Promise<number> {
  await ensureSchema();
  const r = await pool.query("SELECT count(*)::int AS n FROM jobs WHERE source = $1 AND status = 'active'", [source]);
  return r.rows[0].n;
}

/** One batch of jobs. Times only move forward, so two overlapping runs cannot make a live job look unseen. */
const UPSERT_SQL = `INSERT INTO jobs (id, source, source_job_id, company_name, title, location_text, country_code, remote,
         salary_min, salary_max, currency, description_text, display, apply_url, slug, status, dedupe_key,
         first_seen_at, last_seen_at, expires_at, skill_tokens, hidden_reason, content_hash, work_mode, experience_level, job_type)
       SELECT x.id, $2, x.source_job_id, x.company_name, x.title, x.location_text, x.country_code, x.remote,
         x.salary_min, x.salary_max, x.currency, x.description_text, x.display, x.apply_url, x.slug,
         CASE WHEN x.scam THEN 'hidden' ELSE 'active' END, x.dedupe_key,
         $3::timestamptz, $3::timestamptz, $3::timestamptz + make_interval(days => $4), x.skill_tokens,
         CASE WHEN x.scam THEN 'scam' END, x.content_hash, x.work_mode, x.experience_level, x.job_type
       FROM jsonb_to_recordset($1::jsonb) AS x(
         id text, source_job_id text, company_name text, title text, location_text text, country_code text,
         remote boolean, salary_min integer, salary_max integer, currency text, description_text text,
         display text, apply_url text, slug text, dedupe_key text, scam boolean, skill_tokens text[], content_hash text, work_mode text, experience_level text, job_type text)
       ON CONFLICT (source, source_job_id) DO UPDATE SET
         company_name = EXCLUDED.company_name, title = EXCLUDED.title, location_text = EXCLUDED.location_text,
         country_code = EXCLUDED.country_code, remote = EXCLUDED.remote, salary_min = EXCLUDED.salary_min,
         salary_max = EXCLUDED.salary_max, currency = EXCLUDED.currency,
         description_text = COALESCE(EXCLUDED.description_text, jobs.description_text), display = EXCLUDED.display,
         apply_url = EXCLUDED.apply_url, dedupe_key = EXCLUDED.dedupe_key,
         skill_tokens = CASE WHEN EXCLUDED.description_text IS NULL THEN jobs.skill_tokens ELSE EXCLUDED.skill_tokens END,
         work_mode = CASE WHEN EXCLUDED.description_text IS NULL THEN COALESCE(jobs.work_mode, EXCLUDED.work_mode) ELSE EXCLUDED.work_mode END,
         experience_level = CASE WHEN EXCLUDED.description_text IS NULL THEN COALESCE(jobs.experience_level, EXCLUDED.experience_level) ELSE EXCLUDED.experience_level END,
         job_type = CASE WHEN EXCLUDED.description_text IS NULL THEN COALESCE(jobs.job_type, EXCLUDED.job_type) ELSE EXCLUDED.job_type END,
         last_seen_at = GREATEST(jobs.last_seen_at, EXCLUDED.last_seen_at), expires_at = GREATEST(jobs.expires_at, EXCLUDED.expires_at),
         status = CASE
           WHEN jobs.status = 'hidden' AND COALESCE(jobs.hidden_reason, 'admin') = 'admin' THEN 'hidden'
           WHEN EXCLUDED.status = 'hidden' THEN 'hidden'
           WHEN EXCLUDED.description_text IS NULL AND jobs.hidden_reason = 'scam' THEN 'hidden'
           ELSE 'active' END,
         hidden_reason = CASE
           WHEN jobs.status = 'hidden' AND COALESCE(jobs.hidden_reason, 'admin') = 'admin' THEN 'admin'
           WHEN EXCLUDED.status = 'hidden' THEN 'scam'
           WHEN EXCLUDED.description_text IS NULL AND jobs.hidden_reason = 'scam' THEN 'scam'
           ELSE NULL END,
         content_hash = CASE WHEN EXCLUDED.description_text IS NULL
           THEN split_part(EXCLUDED.content_hash, '.', 1) || '.' || COALESCE(NULLIF(split_part(jobs.content_hash, '.', 2), ''), '-')
           ELSE EXCLUDED.content_hash END
       RETURNING (xmax = 0) AS inserted`;

/**
 * Saves what a source lists now. A job already stored is updated and its sighting time moves
 * forward; its slug never changes. A job an admin hid stays hidden; a job a scam pattern
 * matches is stored hidden. A job that was removed and is listed again becomes active.
 */
export async function upsertJobs(
  source: string,
  jobs: NormalizedJob[],
  now: Date
): Promise<{ inserted: number; updated: number; skipped: number }> {
  await ensureSchema();
  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  // The same job twice in one feed would make Postgres refuse the batch; keep the last.
  const bySourceId = new Map(jobs.map((j) => [j.sourceJobId, j]));
  const list = [...bySourceId.values()];
  for (let i = 0; i < list.length; i += UPSERT_CHUNK) {
    const rows = list.slice(i, i + UPSERT_CHUNK).map((j) => ({
      id: randomUUID(),
      source_job_id: j.sourceJobId,
      company_name: j.companyName,
      title: j.title,
      location_text: j.locationText,
      country_code: j.countryCode,
      remote: j.remote,
      salary_min: j.salaryMin,
      salary_max: j.salaryMax,
      currency: j.currency,
      description_text: j.descriptionText,
      display: j.display,
      apply_url: j.applyUrl,
      slug: makeSlug(j.title, j.companyName),
      dedupe_key: j.dedupeKey,
      scam: j.scamReason !== null,
      skill_tokens: j.skillTokens,
      content_hash: j.contentHash,
      work_mode: j.workMode,
      experience_level: j.experienceLevel,
      job_type: j.jobType,
      has_description: j.descriptionText !== null,
    }));
    const save = async (batch: typeof rows) => {
      const r = await pool.query(UPSERT_SQL, [JSON.stringify(batch), source, now, JOB_LIFETIME_DAYS]);
      for (const row of r.rows) {
        if (row.inserted) inserted++;
        else updated++;
      }
    };
    // A job whose content has not changed is only touched (sighting time moves, nothing else is
    // rewritten), which keeps the daily run cheap: the large description and the search index stay put.
    const known = await pool.query("SELECT source_job_id, content_hash FROM jobs WHERE source = $1 AND source_job_id = ANY($2)", [
      source,
      rows.map((r) => r.source_job_id),
    ]);
    const stored = new Map<string, string>(known.rows.map((r) => [r.source_job_id, r.content_hash ?? ""]));
    const sameAsStored = (r: (typeof rows)[number]) => {
      const old = stored.get(r.source_job_id);
      if (!old) return false;
      // No description this run: compare the listing part only.
      return r.has_description ? old === r.content_hash : old.split(".")[0] === r.content_hash.split(".")[0];
    };
    const unchanged = rows.filter(sameAsStored);
    const changed = rows.filter((r) => !sameAsStored(r));
    if (unchanged.length) {
      const t = await pool.query(
        `UPDATE jobs SET last_seen_at = GREATEST(last_seen_at, $3::timestamptz),
           expires_at = GREATEST(expires_at, $3::timestamptz + make_interval(days => $4)),
           status = CASE WHEN status = 'hidden' THEN 'hidden' ELSE 'active' END
         WHERE source = $1 AND source_job_id = ANY($2)`,
        [source, unchanged.map((r) => r.source_job_id), now, JOB_LIFETIME_DAYS]
      );
      updated += t.rowCount ?? 0;
    }
    try {
      await save(changed);
    } catch {
      // One bad row must not stop the rest of the batch: save them one at a time and skip the bad ones.
      for (const row of changed) {
        try {
          await save([row]);
        } catch {
          skipped++;
        }
      }
    }
  }
  return { inserted, updated, skipped };
}

/** Marks jobs of this source that the run did not see as removed. Hidden jobs are left as they are. */
export async function removeUnseenJobs(source: string, runStartedAt: Date): Promise<number> {
  const r = await pool.query(
    "UPDATE jobs SET status = 'removed' WHERE source = $1 AND status = 'active' AND last_seen_at < $2",
    [source, runStartedAt]
  );
  return r.rowCount ?? 0;
}

/** Jobs no source has listed for 30 days stop showing. Cheap; called once per ingestion slice. */
export async function expireOldJobs(now: Date): Promise<number> {
  await ensureSchema();
  const r = await pool.query("UPDATE jobs SET status = 'expired' WHERE status = 'active' AND expires_at < $1", [now]);
  return r.rowCount ?? 0;
}

// ---------- ingestion bookkeeping, clean-up and the admin source-health page ----------

/** When each source last started a run (never-run sources are absent). */
export async function lastRunTimes(sources: string[]): Promise<Map<string, Date>> {
  await ensureSchema();
  if (!sources.length) return new Map();
  const r = await pool.query(
    "SELECT source, max(started_at) AS last FROM job_source_runs WHERE source = ANY($1) GROUP BY source",
    [sources]
  );
  return new Map(r.rows.map((row) => [row.source as string, row.last as Date]));
}

export type SourceHealthRow = {
  source: string;
  started_at: Date;
  finished_at: Date | null;
  fetched: number;
  inserted: number;
  updated: number;
  removed: number;
  error: string | null;
  active: number;
};

/** The latest run of every source, with how many of its jobs are showing now. Problems first. */
export async function latestRunPerSource(): Promise<SourceHealthRow[]> {
  await ensureSchema();
  const r = await pool.query(
    `SELECT r.source, r.started_at, r.finished_at, r.fetched, r.inserted, r.updated, r.removed, r.error,
            COALESCE(c.active, 0) AS active
       FROM (SELECT DISTINCT ON (source) * FROM job_source_runs ORDER BY source, started_at DESC) r
       LEFT JOIN (SELECT source, count(*)::int AS active FROM jobs WHERE status = 'active' GROUP BY source) c
         ON c.source = r.source
      ORDER BY (r.error IS NOT NULL) DESC, (r.finished_at IS NULL) DESC, r.source`
  );
  return r.rows.map((row) => ({ ...row, active: Number(row.active) }));
}

export type JobsStorage = {
  jobsRows: number;
  jobsBytes: number;
  avgDescriptionBytes: number;
  databaseBytes: number;
  byStatus: Record<string, number>;
};

/** Space the feed uses. The spec's size estimate is a guess until a staging run measures it. */
export async function jobsStorage(): Promise<JobsStorage> {
  await ensureSchema();
  const [size, status] = await Promise.all([
    pool.query(
      `SELECT pg_total_relation_size('jobs') AS jobs_bytes, pg_database_size(current_database()) AS db_bytes,
              count(*)::int AS n, COALESCE(avg(octet_length(description_text)), 0)::int AS avg_desc
         FROM jobs`
    ),
    pool.query("SELECT status, count(*)::int AS n FROM jobs GROUP BY status"),
  ]);
  const row = size.rows[0];
  return {
    jobsRows: row.n,
    jobsBytes: Number(row.jobs_bytes),
    avgDescriptionBytes: row.avg_desc,
    databaseBytes: Number(row.db_bytes),
    byStatus: Object.fromEntries(status.rows.map((s) => [s.status as string, s.n as number])),
  };
}

export const BLANK_AFTER_DAYS = 7;
export const DELETE_AFTER_DAYS = 90;
export const KEEP_RUNS_DAYS = 30;

/**
 * Daily clean-up: a job that is no longer showing loses its description 7 days after its expiry date,
 * and the row goes 90 days after it. Old run rows go after 30 days. Tracker entries keep their own copy.
 */
export async function cleanupJobs(now: Date): Promise<{ blanked: number; deleted: number; runsDeleted: number }> {
  await ensureSchema();
  const blanked = await pool.query(
    `UPDATE jobs SET description_text = NULL
      WHERE status <> 'active' AND description_text IS NOT NULL AND expires_at < $1::timestamptz - make_interval(days => $2)`,
    [now, BLANK_AFTER_DAYS]
  );
  const deleted = await pool.query("DELETE FROM jobs WHERE expires_at < $1::timestamptz - make_interval(days => $2)", [now, DELETE_AFTER_DAYS]);
  const runs = await pool.query("DELETE FROM job_source_runs WHERE started_at < $1::timestamptz - make_interval(days => $2)", [now, KEEP_RUNS_DAYS]);
  return { blanked: blanked.rowCount ?? 0, deleted: deleted.rowCount ?? 0, runsDeleted: runs.rowCount ?? 0 };
}
