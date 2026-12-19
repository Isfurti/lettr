import pool, { ensureSchema } from "@/lib/db";
import {
  isReportReason,
  REPORT_REASONS,
  type ReportReason,
} from "@/lib/job-report-reasons";

export type ReportResult = "reported" | "already" | "missing";

/**
 * One report per member per job. A second report from the same member changes nothing and still answers "already", so the
 * member sees the same thank-you and a repeat can never count twice. A job that is gone (or hidden) cannot be reported.
 * Nothing here hides or closes a job: reports are read by an admin, who decides.
 */
export async function reportJob(
  userId: string,
  slug: string,
  reason: ReportReason,
): Promise<ReportResult> {
  await ensureSchema();
  const job = await pool.query(
    "SELECT id FROM jobs WHERE slug = $1 AND status <> 'hidden'",
    [slug],
  );
  if (!job.rowCount) return "missing";
  const r = await pool.query(
    `INSERT INTO job_reports (job_id, user_id, reason) VALUES ($1, $2, $3)
     ON CONFLICT (job_id, user_id) DO NOTHING RETURNING 1`,
    [job.rows[0].id, userId, reason],
  );
  return r.rowCount ? "reported" : "already";
}

export type ReportedJob = {
  slug: string;
  title: string;
  companyName: string;
  status: string;
  warned: boolean;
  hiddenReason: string | null;
  total: number;
  byReason: Record<ReportReason, number>;
  lastReportedAt: Date;
};

/** Jobs that have been reported, the most reported first. For the admin page; never shows who reported. */
export async function reportedJobs(limit = 100): Promise<ReportedJob[]> {
  await ensureSchema();
  const { rows } = await pool.query(
    `SELECT j.slug, j.title, j.company_name, j.status, (j.scam_warning_at IS NOT NULL) AS warned, j.hidden_reason, count(*)::int AS total, max(r.created_at) AS last_at,
            ${REPORT_REASONS.map((x) => `count(*) FILTER (WHERE r.reason = '${x}')::int AS n_${x}`).join(", ")}
       FROM job_reports r JOIN jobs j ON j.id = r.job_id
      GROUP BY j.id ORDER BY total DESC, last_at DESC LIMIT $1`,
    [Math.min(Math.max(limit, 1), 500)],
  );
  return rows.map((x) => ({
    slug: x.slug,
    title: x.title,
    companyName: x.company_name,
    status: x.status,
    warned: Boolean(x.warned),
    hiddenReason: x.hidden_reason ?? null,
    total: x.total,
    lastReportedAt: x.last_at,
    byReason: Object.fromEntries(
      REPORT_REASONS.map((k) => [k, x[`n_${k}`] as number]),
    ) as Record<ReportReason, number>,
  }));
}

export { isReportReason };
