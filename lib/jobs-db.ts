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

/**
 * Saves what a source lists now. A job already stored is updated and its sighting time moves
 * forward; its slug never changes. A job an admin hid stays hidden; a job a scam pattern
 * matches is stored hidden. A job that was removed and is listed again becomes active.
 */
export async function upsertJobs(
  source: string,
  jobs: NormalizedJob[],
  now: Date
): Promise<{ inserted: number; updated: number }> {
  await ensureSchema();
  let inserted = 0;
  let updated = 0;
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
    }));
    const r = await pool.query(
      `INSERT INTO jobs (id, source, source_job_id, company_name, title, location_text, country_code, remote,
         salary_min, salary_max, currency, description_text, display, apply_url, slug, status, dedupe_key,
         first_seen_at, last_seen_at, expires_at, skill_tokens)
       SELECT x.id, $2, x.source_job_id, x.company_name, x.title, x.location_text, x.country_code, x.remote,
         x.salary_min, x.salary_max, x.currency, x.description_text, x.display, x.apply_url, x.slug,
         CASE WHEN x.scam THEN 'hidden' ELSE 'active' END, x.dedupe_key,
         $3::timestamptz, $3::timestamptz, $3::timestamptz + make_interval(days => $4), x.skill_tokens
       FROM jsonb_to_recordset($1::jsonb) AS x(
         id text, source_job_id text, company_name text, title text, location_text text, country_code text,
         remote boolean, salary_min integer, salary_max integer, currency text, description_text text,
         display text, apply_url text, slug text, dedupe_key text, scam boolean, skill_tokens text[])
       ON CONFLICT (source, source_job_id) DO UPDATE SET
         company_name = EXCLUDED.company_name, title = EXCLUDED.title, location_text = EXCLUDED.location_text,
         country_code = EXCLUDED.country_code, remote = EXCLUDED.remote, salary_min = EXCLUDED.salary_min,
         salary_max = EXCLUDED.salary_max, currency = EXCLUDED.currency,
         description_text = COALESCE(EXCLUDED.description_text, jobs.description_text), display = EXCLUDED.display,
         apply_url = EXCLUDED.apply_url, dedupe_key = EXCLUDED.dedupe_key,
         skill_tokens = CASE WHEN EXCLUDED.description_text IS NULL THEN jobs.skill_tokens ELSE EXCLUDED.skill_tokens END,
         last_seen_at = EXCLUDED.last_seen_at, expires_at = EXCLUDED.expires_at,
         status = CASE WHEN EXCLUDED.status = 'hidden' OR jobs.status = 'hidden' THEN 'hidden' ELSE 'active' END
       RETURNING (xmax = 0) AS inserted`,
      [JSON.stringify(rows), source, now, JOB_LIFETIME_DAYS]
    );
    for (const row of r.rows) {
      if (row.inserted) inserted++;
      else updated++;
    }
  }
  return { inserted, updated };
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
