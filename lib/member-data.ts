import pool, { ensureSchema } from "./db";
import { exportJobData, type JobDataExport } from "./job-data";

/** Most bytes the Settings download may hold (Vercel's response limit is about 4.5 MB). Resume photos are left out to stay under it. */
export const EXPORT_MAX_BYTES = 3_500_000;

type Iso = string | null;
const iso = (d: unknown): Iso =>
  d instanceof Date ? d.toISOString() : d == null ? null : String(d);

export type MemberDataExport = {
  exportedAt: string;
  account: {
    name: string;
    email: string;
    phone: string | null;
    workEmail: string | null;
    workEmailVerified: boolean;
    joined: Iso;
  };
  resumes: {
    title: string;
    template: string;
    createdAt: Iso;
    updatedAt: Iso;
    data: unknown;
  }[];
  applications: Record<string, unknown>[];
  jobData: JobDataExport | null;
};

/** Removes every photo field from a resume's data, however deep, so the download stays small. */
export function stripPhotos(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripPhotos);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (/^photo/i.test(k)) continue;
      out[k] = stripPhotos(v);
    }
    return out;
  }
  return value;
}

/**
 * Everything Lettr holds about one member that they can use elsewhere: account, resumes, tracker and job data. Only that member's own
 * rows are read. Password hashes, sign-in tokens and the work-email verification token are never included.
 */
export async function exportMemberData(
  userId: string,
  now: Date = new Date(),
): Promise<MemberDataExport | null> {
  await ensureSchema();
  const u = await pool.query(
    "SELECT name, email, phone, work_email, work_email_verified_at, created_at FROM users WHERE id = $1",
    [userId],
  );
  const user = u.rows[0];
  if (!user) return null;
  const [resumes, apps, jobData] = await Promise.all([
    pool.query(
      "SELECT title, template, data, created_at, updated_at FROM resumes WHERE user_id = $1 ORDER BY created_at, id",
      [userId],
    ),
    pool.query(
      "SELECT company, role, url, location, status, applied_on, next_step, next_step_on, notes, created_at, updated_at FROM job_applications WHERE user_id = $1 ORDER BY created_at, id",
      [userId],
    ),
    exportJobData(userId, now),
  ]);
  return {
    exportedAt: now.toISOString(),
    account: {
      name: user.name ?? "",
      email: user.email,
      phone: user.phone ?? null,
      workEmail: user.work_email ?? null,
      workEmailVerified: Boolean(user.work_email_verified_at),
      joined: iso(user.created_at),
    },
    resumes: resumes.rows.map((r) => ({
      title: r.title,
      template: r.template,
      createdAt: iso(r.created_at),
      updatedAt: iso(r.updated_at),
      data: stripPhotos(r.data),
    })),
    applications: apps.rows.map((a) => ({
      company: a.company,
      role: a.role,
      url: a.url,
      location: a.location,
      status: a.status,
      appliedOn:
        a.applied_on instanceof Date
          ? a.applied_on.toISOString().slice(0, 10)
          : a.applied_on,
      nextStep: a.next_step,
      nextStepOn:
        a.next_step_on instanceof Date
          ? a.next_step_on.toISOString().slice(0, 10)
          : a.next_step_on,
      notes: a.notes,
      createdAt: iso(a.created_at),
      updatedAt: iso(a.updated_at),
    })),
    jobData,
  };
}
