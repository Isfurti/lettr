import { randomUUID } from "node:crypto";
import pool, { ensureSchema } from "./db";
import { MAX_APPLICATIONS } from "./applications";
import { canTrackJob, type LimitTier } from "./limits";
import type { ApplicationRow } from "./db";

/** The copy of a job kept on the tracker entry, so it survives the job expiring or being deleted. */
export type JobSnapshot = {
  title: string;
  company: string;
  location: string | null;
  applyUrl: string;
  excerpt: string;
};

export type SaveJobResult =
  | { status: "saved" | "already"; application: ApplicationRow }
  | { status: "closed" }
  | { status: "full"; reason: string; upgradeRequired: boolean };

const EXCERPT_CHARS = 600;
const cut = (s: string, n: number) => Array.from(s).slice(0, n).join("");

const COLUMNS = `id, user_id, company, role, url, location, status, applied_on, next_step, next_step_on, notes, job_post, resume_id, created_at, updated_at`;

/**
 * Saves a listed job to the member's tracker as "Saved", with a copy of its details.
 * The same job is never saved twice: a second save returns the first entry and does not count against the
 * limit. The limit checks and the insert run under a lock on the member's row, so two saves at once cannot
 * go past the plan limit or the 500-entry cap.
 */
export async function saveJobToTracker(userId: string, tier: LimitTier, slug: string, now = new Date()): Promise<SaveJobResult> {
  await ensureSchema();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", [userId]);

    const jr = await client.query(
      `SELECT id, title, company_name, location_text, remote, apply_url, description_text, status, expires_at FROM jobs WHERE slug = $1`,
      [slug]
    );
    const job = jr.rows[0];
    if (!job || job.status !== "active" || new Date(job.expires_at) <= now) {
      // A job that is already on the tracker is still reported as saved, even if it has since closed.
      const had = job
        ? await client.query(`SELECT ${COLUMNS} FROM job_applications WHERE user_id = $1 AND job_id = $2`, [userId, job.id])
        : null;
      await client.query("ROLLBACK");
      if (had?.rows[0] && job.status !== "hidden") return { status: "already", application: had.rows[0] };
      return { status: "closed" };
    }

    const existing = await client.query(`SELECT ${COLUMNS} FROM job_applications WHERE user_id = $1 AND job_id = $2`, [userId, job.id]);
    if (existing.rows[0]) {
      await client.query("ROLLBACK");
      return { status: "already", application: existing.rows[0] };
    }

    const tracked = Number((await client.query("SELECT count(*)::int AS n FROM job_applications WHERE user_id = $1", [userId])).rows[0].n);
    if (tracked >= MAX_APPLICATIONS) {
      await client.query("ROLLBACK");
      return { status: "full", reason: `You can track up to ${MAX_APPLICATIONS} applications. Delete some old ones first.`, upgradeRequired: false };
    }
    const plan = canTrackJob(tier, tracked);
    if (!plan.allowed) {
      await client.query("ROLLBACK");
      return { status: "full", reason: plan.reason, upgradeRequired: true };
    }

    const location: string | null = job.location_text || (job.remote ? "Remote" : null);
    const snapshot: JobSnapshot = {
      title: cut(job.title, 200),
      company: cut(job.company_name, 200),
      location: location ? cut(location, 200) : null,
      applyUrl: cut(job.apply_url, 1000),
      excerpt: cut(job.description_text ?? "", EXCERPT_CHARS),
    };
    const ins = await client.query(
      `INSERT INTO job_applications (id, user_id, company, role, url, location, status, job_id, job_snapshot)
       VALUES ($1,$2,$3,$4,$5,$6,'saved',$7,$8)
       ON CONFLICT (user_id, job_id) WHERE job_id IS NOT NULL DO NOTHING
       RETURNING ${COLUMNS}`,
      [randomUUID(), userId, snapshot.company, snapshot.title, snapshot.applyUrl, snapshot.location, job.id, JSON.stringify(snapshot)]
    );
    await client.query("COMMIT");
    return { status: ins.rows[0] ? "saved" : "already", application: ins.rows[0] };
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/** Whether this member already has the job on their tracker. */
export async function isJobSaved(userId: string, slug: string): Promise<boolean> {
  await ensureSchema();
  const r = await pool.query(
    `SELECT 1 FROM job_applications a JOIN jobs j ON j.id = a.job_id WHERE a.user_id = $1 AND j.slug = $2 LIMIT 1`,
    [userId, slug]
  );
  return (r.rowCount ?? 0) > 0;
}
