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
  | { status: "bad_resume" }
  | { status: "full"; reason: string; upgradeRequired: boolean };

const EXCERPT_CHARS = 600;
const cut = (s: string, n: number) => Array.from(s).slice(0, n).join("");

/**
 * Records the job as saved in the member's match list. A job saved from search is then never suggested to them,
 * and removing the tracker entry later does not change that.
 */
async function recordSaved(client: { query: (sql: string, v: unknown[]) => Promise<unknown> }, userId: string, jobId: string) {
  await client.query(
    `INSERT INTO job_matches (id, user_id, job_id, score, matched_terms, state, acted_at)
     VALUES ($1, $2, $3, 0, '[]', 'saved', now())
     ON CONFLICT (user_id, job_id) DO UPDATE SET state = 'saved', acted_at = now() WHERE job_matches.state <> 'saved'`,
    [randomUUID(), userId, jobId]
  );
}

const COLUMNS = `id, user_id, company, role, url, location, status, applied_on, next_step, next_step_on, notes, job_post, resume_id, created_at, updated_at`;

/**
 * Saves a listed job to the member's tracker as "Saved", with a copy of its details.
 * The same job is never saved twice: a second save returns the first entry and does not count against the
 * limit. The limit checks and the insert run under a lock on the member's row, so two saves at once cannot
 * go past the plan limit or the 500-entry cap.
 *
 * With `linkResumeId` (a tailored copy the member made for this job) the entry is also pointed at that copy,
 * whether the entry is new or was already there.
 */
export async function saveJobToTracker(
  userId: string,
  tier: LimitTier,
  slug: string,
  now = new Date(),
  opts: { linkResumeId?: string } = {}
): Promise<SaveJobResult> {
  await ensureSchema();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", [userId]);

    // Only the member's own tailored copies can be linked, never an original or someone else's resume.
    const linkId = opts.linkResumeId ?? null;
    if (linkId) {
      const own = await client.query("SELECT 1 FROM resumes WHERE id = $1 AND user_id = $2 AND parent_id IS NOT NULL", [linkId, userId]);
      if (!own.rowCount) {
        await client.query("ROLLBACK");
        return { status: "bad_resume" };
      }
    }
    const link = async (row: ApplicationRow): Promise<ApplicationRow> => {
      if (!linkId) return row;
      const u = await client.query(`UPDATE job_applications SET resume_id = $3, updated_at = now() WHERE id = $1 AND user_id = $2 RETURNING ${COLUMNS}`, [row.id, userId, linkId]);
      return u.rows[0];
    };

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
      if (had?.rows[0] && job.status !== "hidden") {
        const row = await link(had.rows[0]);
        await recordSaved(client, userId, job.id);
        await client.query("COMMIT");
        return { status: "already", application: row };
      }
      await client.query("ROLLBACK");
      return { status: "closed" };
    }

    const existing = await client.query(`SELECT ${COLUMNS} FROM job_applications WHERE user_id = $1 AND job_id = $2`, [userId, job.id]);
    if (existing.rows[0]) {
      const row = await link(existing.rows[0]);
      await recordSaved(client, userId, job.id);
      await client.query("COMMIT");
      return { status: "already", application: row };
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
      `INSERT INTO job_applications (id, user_id, company, role, url, location, status, job_id, job_snapshot, resume_id)
       VALUES ($1,$2,$3,$4,$5,$6,'saved',$7,$8,$9)
       ON CONFLICT (user_id, job_id) WHERE job_id IS NOT NULL DO NOTHING
       RETURNING ${COLUMNS}`,
      [randomUUID(), userId, snapshot.company, snapshot.title, snapshot.applyUrl, snapshot.location, job.id, JSON.stringify(snapshot), linkId]
    );
    await recordSaved(client, userId, job.id);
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
