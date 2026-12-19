import pool, { ensureSchema } from "@/lib/db";

/**
 * Admin actions on one job. Each returns false when nothing changed (no such job, or already in that state), so the
 * caller can say so instead of pretending.
 *
 * Hide works on an active job only (a removed or expired job is already off the lists, and Restore would wrongly make it live). Hide sets status "hidden" with reason "admin", which the ingest keeps as it is (lib/jobs-db.ts), so a hidden job does not
 * come back on the next run. Restore only undoes an admin hide: a job hidden as a scam by the ingest stays hidden.
 */
export async function setJobHidden(
  slug: string,
  hide: boolean,
): Promise<boolean> {
  await ensureSchema();
  const r = hide
    ? await pool.query(
        "UPDATE jobs SET status = 'hidden', hidden_reason = 'admin' WHERE slug = $1 AND status = 'active'",
        [slug],
      )
    : await pool.query(
        "UPDATE jobs SET status = 'active', hidden_reason = NULL WHERE slug = $1 AND status = 'hidden' AND hidden_reason = 'admin'",
        [slug],
      );
  return (r.rowCount ?? 0) > 0;
}

/** Shows or removes the scam-warning banner on a job's page. */
export async function setJobWarning(
  slug: string,
  on: boolean,
): Promise<boolean> {
  await ensureSchema();
  const r = on
    ? await pool.query(
        "UPDATE jobs SET scam_warning_at = now() WHERE slug = $1 AND scam_warning_at IS NULL",
        [slug],
      )
    : await pool.query(
        "UPDATE jobs SET scam_warning_at = NULL WHERE slug = $1 AND scam_warning_at IS NOT NULL",
        [slug],
      );
  return (r.rowCount ?? 0) > 0;
}
