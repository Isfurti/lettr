import { randomBytes, randomUUID } from "node:crypto";
import pool, { ensureSchema } from "./db";
import { ADULT_AGE, ageOn, todayInIndia } from "./age";
import { parseStoredResume } from "./resume-version";
import type { ResumeData } from "./types";

/**
 * Member profile pages (/p/[slug]): a member's resume, without contact details, shown only to other signed-in members
 * and never to search engines. The page, the resume download and the admin list all go through this file, so the
 * visibility rule exists in one place.
 */

export { REPORT_REASONS, REPORT_REASON_LABELS, type ReportReason } from "./report-reasons";
import { REPORT_REASONS, type ReportReason } from "./report-reasons";
export { HEADLINE_MAX } from "./profile-limits";
import { HEADLINE_MAX } from "./profile-limits";
export const REPORT_DETAILS_MAX = 1000;
export const SLUG_PATTERN = /^[A-Za-z0-9_-]{12,64}$/;

export type ProfileRow = {
  user_id: string;
  resume_id: string | null;
  slug: string;
  headline: string;
  show_city: boolean;
  show_links: boolean;
  hidden_at: Date | null;
  visible_from: Date | null;
  notice_sent_at: Date | null;
  disabled_at: Date | null;
  disabled_reason: string | null;
  created_at: Date;
  updated_at: Date;
};

/** 16 random characters from 12 random bytes: it cannot be guessed and holds nothing from the member's name. */
export function newSlug(): string {
  return randomBytes(12).toString("base64url");
}

export type Visibility = { visible: true } | { visible: false; reason: "hidden" | "taken_down" | "no_resume" | "under_18" | "not_yet" };

/**
 * Whether other members may see a profile. `birthDate` is YYYY-MM-DD, or null for a member who has not answered yet
 * (existing members count as adults until they do). The age is worked out on the day asked, so a member who turns 18
 * becomes visible that day with nothing to update.
 */
export function profileVisibility(
  row: Pick<ProfileRow, "resume_id" | "hidden_at" | "visible_from" | "disabled_at">,
  birthDate: string | null,
  now: Date = new Date()
): Visibility {
  if (row.disabled_at) return { visible: false, reason: "taken_down" };
  if (row.hidden_at) return { visible: false, reason: "hidden" };
  if (!row.resume_id) return { visible: false, reason: "no_resume" };
  if (birthDate && ageOn(birthDate, todayInIndia(now)) < ADULT_AGE) return { visible: false, reason: "under_18" };
  // No date means nobody scheduled it, so it stays hidden until someone does.
  if (!row.visible_from || row.visible_from.getTime() > now.getTime()) return { visible: false, reason: "not_yet" };
  return { visible: true };
}

/* ---------- What a profile shows ---------- */

export type SharedResume = Pick<
  ResumeData,
  "summary" | "experience" | "education" | "skills" | "skillGroups" | "projects" | "certifications" | "languages" | "achievements" | "customSections" | "customization"
> & { contact: { fullName: string; email: string; phone?: string; location?: string; linkedin?: string; website?: string } };

/**
 * A copy of the resume with only what a profile may show. It is built from a list of allowed fields, so a field added
 * to resumes later is left out until someone adds it here. Email and phone are always empty. The city is kept only if
 * the member ticked it. Links are kept only on the page and only if ticked; the download never has them. Date of
 * birth, nationality, visa status and the photo are never shown.
 */
export function sharedResume(data: ResumeData, opts: { showCity: boolean; showLinks: boolean; forDownload?: boolean }): SharedResume {
  const c = data.contact ?? { fullName: "", email: "" };
  const links = opts.showLinks && !opts.forDownload;
  const { photoDataUrl: _p, photoOriginalDataUrl: _o, photoZoom: _z, photoOffsetX: _x, photoOffsetY: _y, showPhoto: _s, ...look } = data.customization ?? {};
  void [_p, _o, _z, _x, _y, _s];
  return {
    contact: {
      fullName: c.fullName ?? "",
      email: "",
      ...(opts.showCity && c.location ? { location: c.location } : {}),
      ...(links && c.linkedin ? { linkedin: c.linkedin } : {}),
      ...(links && c.website ? { website: c.website } : {}),
    },
    summary: data.summary ?? "",
    experience: data.experience ?? [],
    education: data.education ?? [],
    skills: data.skills ?? [],
    ...(data.skillGroups ? { skillGroups: data.skillGroups } : {}),
    ...(data.projects ? { projects: data.projects.map((p) => (opts.forDownload || !links ? { ...p, link: undefined } : p)) } : {}),
    ...(data.certifications ? { certifications: data.certifications } : {}),
    ...(data.languages ? { languages: data.languages } : {}),
    ...(data.achievements ? { achievements: data.achievements } : {}),
    ...(data.customSections ? { customSections: data.customSections } : {}),
    customization: { ...look, showPhoto: false },
  };
}

/* ---------- Reading ---------- */

async function birthDateOf(userId: string): Promise<string | null> {
  const r = await pool.query("SELECT to_char(birth_date, 'YYYY-MM-DD') AS b FROM users WHERE id = $1", [userId]);
  return (r.rows[0]?.b as string | null | undefined) ?? null;
}

export async function getProfileByUser(userId: string): Promise<ProfileRow | null> {
  await ensureSchema();
  const r = await pool.query("SELECT * FROM member_profiles WHERE user_id = $1", [userId]);
  return (r.rows[0] as ProfileRow | undefined) ?? null;
}

export type OwnProfile = {
  profile: ProfileRow | null;
  visibility: Visibility | null;
  /** The member's own resumes (not tailored copies), to choose from. */
  resumes: { id: string; title: string }[];
};

export async function getOwnProfile(userId: string, now: Date = new Date()): Promise<OwnProfile> {
  await ensureSchema();
  const [profile, resumes] = await Promise.all([
    getProfileByUser(userId),
    pool.query("SELECT id, title FROM resumes WHERE user_id = $1 AND parent_id IS NULL ORDER BY updated_at DESC LIMIT 50", [userId]),
  ]);
  const visibility = profile ? profileVisibility(profile, await birthDateOf(userId), now) : null;
  return { profile, visibility, resumes: resumes.rows as { id: string; title: string }[] };
}

export type PublicProfile = {
  slug: string;
  userId: string;
  headline: string;
  resume: SharedResume;
  template: string;
  showCity: boolean;
  showLinks: boolean;
};

export type LoadedProfile =
  | { status: "not_found" }
  | { status: "ok"; profile: PublicProfile; isOwner: boolean; visibility: Visibility };

type Loaded = { row: ProfileRow & { resume_data: string; resume_template: string | null }; data: ResumeData; isOwner: boolean; visibility: Visibility };

/**
 * Finds a profile for a viewer. Anyone but the owner gets null for a profile that is not visible, so nothing ever says
 * whether a hidden address exists. The owner gets their own profile either way, to check it.
 */
async function loadFor(slug: string, viewerId: string, now: Date): Promise<Loaded | null> {
  if (!SLUG_PATTERN.test(slug)) return null;
  await ensureSchema();
  const r = await pool.query(
    `SELECT p.*, r.data::text AS resume_data, r.template AS resume_template
       FROM member_profiles p LEFT JOIN resumes r ON r.id = p.resume_id AND r.user_id = p.user_id
      WHERE p.slug = $1`,
    [slug]
  );
  const row = r.rows[0] as (ProfileRow & { resume_data: string | null; resume_template: string | null }) | undefined;
  if (!row) return null;
  const isOwner = row.user_id === viewerId;
  const visibility = profileVisibility(row, await birthDateOf(row.user_id), now);
  if (!visibility.visible && !isOwner) return null;
  if (!row.resume_data) return null;
  try {
    return { row: row as Loaded["row"], data: parseStoredResume(row.resume_data), isOwner, visibility };
  } catch {
    return null;
  }
}

/** What the profile page shows. */
export async function loadProfile(slug: string, viewerId: string, now: Date = new Date()): Promise<LoadedProfile> {
  const l = await loadFor(slug, viewerId, now);
  if (!l) return { status: "not_found" };
  return {
    status: "ok",
    isOwner: l.isOwner,
    visibility: l.visibility,
    profile: {
      slug: l.row.slug,
      userId: l.row.user_id,
      headline: l.row.headline,
      resume: sharedResume(l.data, { showCity: l.row.show_city, showLinks: l.row.show_links }),
      template: l.row.resume_template ?? "classic",
      showCity: l.row.show_city,
      showLinks: l.row.show_links,
    },
  };
}

/** What the resume download holds: the same fields as the page, and never any link. */
export async function loadProfileForDownload(slug: string, viewerId: string, now: Date = new Date()): Promise<{ resume: SharedResume; template: string } | null> {
  const l = await loadFor(slug, viewerId, now);
  if (!l) return null;
  return { resume: sharedResume(l.data, { showCity: l.row.show_city, showLinks: false, forDownload: true }), template: l.row.resume_template ?? "classic" };
}

/* ---------- Writing ---------- */

export type ProfilePatch = { resumeId?: string; headline?: string; showCity?: boolean; showLinks?: boolean; hidden?: boolean };
export type SaveResult = { ok: true; profile: ProfileRow; created: boolean } | { ok: false; error: "no_resume" | "bad_resume" | "birth_date_needed" };

const cleanHeadline = (s: string) => Array.from(s.replace(/\s+/g, " ").trim()).slice(0, HEADLINE_MAX).join("");

/**
 * Creates the member's profile on the first save, then changes only what the patch names. A new profile is visible at
 * once (the member chose to make it); the hide switch turns it off. Only the member's own resumes can be chosen, never
 * a tailored copy.
 */
export async function saveProfile(userId: string, patch: ProfilePatch, now: Date = new Date()): Promise<SaveResult> {
  await ensureSchema();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [userId]);
    const have = (await client.query("SELECT * FROM member_profiles WHERE user_id = $1", [userId])).rows[0] as ProfileRow | undefined;

    let resumeId: string | null | undefined = patch.resumeId;
    if (resumeId !== undefined) {
      const ok = await client.query("SELECT 1 FROM resumes WHERE id = $1 AND user_id = $2 AND parent_id IS NULL", [resumeId, userId]);
      if (!ok.rowCount) {
        await client.query("ROLLBACK");
        return { ok: false, error: "bad_resume" };
      }
    } else if (!have) {
      const first = await client.query("SELECT id FROM resumes WHERE user_id = $1 AND parent_id IS NULL ORDER BY updated_at DESC LIMIT 1", [userId]);
      resumeId = first.rows[0]?.id ?? null;
      if (!resumeId) {
        await client.query("ROLLBACK");
        return { ok: false, error: "no_resume" };
      }
    }

    let row: ProfileRow;
    if (!have) {
      // A new profile needs the date of birth: the page asks for it, but the server must not rely on the page.
      const dob = await client.query("SELECT birth_date FROM users WHERE id = $1", [userId]);
      if (!dob.rows[0]?.birth_date) {
        await client.query("ROLLBACK");
        return { ok: false, error: "birth_date_needed" };
      }
      const ins = await client.query(
        `INSERT INTO member_profiles (user_id, resume_id, slug, headline, show_city, show_links, hidden_at, visible_from)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [userId, resumeId, newSlug(), cleanHeadline(patch.headline ?? ""), patch.showCity ?? false, patch.showLinks ?? false, patch.hidden ? now : null, now]
      );
      row = ins.rows[0];
    } else {
      const sets: string[] = ["updated_at = now()"];
      const vals: unknown[] = [userId];
      const set = (col: string, v: unknown) => {
        vals.push(v);
        sets.push(`${col} = $${vals.length}`);
      };
      if (resumeId !== undefined) set("resume_id", resumeId);
      if (patch.headline !== undefined) set("headline", cleanHeadline(patch.headline));
      if (patch.showCity !== undefined) set("show_city", patch.showCity);
      if (patch.showLinks !== undefined) set("show_links", patch.showLinks);
      if (patch.hidden !== undefined) set("hidden_at", patch.hidden ? (have.hidden_at ?? now) : null);
      const upd = await client.query(`UPDATE member_profiles SET ${sets.join(", ")} WHERE user_id = $1 RETURNING *`, vals);
      row = upd.rows[0];
    }
    await client.query("COMMIT");
    return { ok: true, profile: row, created: !have };
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/**
 * The member deletes their profile page. The address stops working for good. A profile an admin took down cannot be
 * deleted: otherwise the member could delete it and make a new one, which starts visible.
 */
export async function deleteProfile(userId: string): Promise<"deleted" | "none" | "taken_down"> {
  await ensureSchema();
  const r = await pool.query("DELETE FROM member_profiles WHERE user_id = $1 AND disabled_at IS NULL", [userId]);
  if (r.rowCount) return "deleted";
  const still = await pool.query("SELECT 1 FROM member_profiles WHERE user_id = $1", [userId]);
  return still.rowCount ? "taken_down" : "none";
}

/* ---------- Reports and takedown ---------- */

/** Records a report about the profile at this address. False when there is no such profile or the reporter is its owner. */
export async function createProfileReport(p: { slug: string; reporterId: string; reporterEmail: string; reason: ReportReason; details: string }): Promise<boolean> {
  if (!SLUG_PATTERN.test(p.slug)) return false;
  await ensureSchema();
  const prof = await pool.query("SELECT user_id FROM member_profiles WHERE slug = $1", [p.slug]);
  const target = prof.rows[0]?.user_id as string | undefined;
  if (!target || target === p.reporterId) return false;
  await pool.query(
    "INSERT INTO member_profile_reports (id, profile_user_id, reason, details, reporter_email) VALUES ($1,$2,$3,$4,$5)",
    [randomUUID(), target, p.reason, Array.from(p.details.trim()).slice(0, REPORT_DETAILS_MAX).join(""), p.reporterEmail]
  );
  return true;
}

export type ReportListRow = {
  id: string;
  profile_user_id: string;
  reason: ReportReason;
  details: string;
  reporter_email: string;
  status: "open" | "actioned" | "dismissed";
  created_at: Date;
  handled_at: Date | null;
  handled_by: string | null;
  slug: string | null;
  owner_email: string | null;
  owner_name: string | null;
  disabled_at: Date | null;
  disabled_reason: string | null;
};

export async function listProfileReports(status?: "open" | "actioned" | "dismissed", limit = 200): Promise<ReportListRow[]> {
  await ensureSchema();
  const r = await pool.query(
    `SELECT rp.*, p.slug, u.email AS owner_email, u.name AS owner_name, p.disabled_at, p.disabled_reason
       FROM member_profile_reports rp
       LEFT JOIN member_profiles p ON p.user_id = rp.profile_user_id
       LEFT JOIN users u ON u.id = rp.profile_user_id
      WHERE ($1::text IS NULL OR rp.status = $1)
      ORDER BY (rp.status = 'open') DESC, rp.created_at DESC LIMIT $2`,
    [status ?? null, limit]
  );
  return r.rows as ReportListRow[];
}

/**
 * An admin takes a profile down (every open report about it is marked actioned) or restores it. Returns false when the
 * member has no profile. The caller writes the audit log.
 */
export async function setProfileTakedown(userId: string, adminId: string, takedown: boolean, reason: string): Promise<boolean> {
  await ensureSchema();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const upd = takedown
      ? await client.query("UPDATE member_profiles SET disabled_at = COALESCE(disabled_at, now()), disabled_reason = $2, updated_at = now() WHERE user_id = $1", [userId, reason.slice(0, 500)])
      : await client.query("UPDATE member_profiles SET disabled_at = NULL, disabled_reason = NULL, updated_at = now() WHERE user_id = $1", [userId]);
    if (!upd.rowCount) {
      await client.query("ROLLBACK");
      return false;
    }
    if (takedown) {
      await client.query(
        "UPDATE member_profile_reports SET status = 'actioned', handled_at = now(), handled_by = $2 WHERE profile_user_id = $1 AND status = 'open'",
        [userId, adminId]
      );
    }
    await client.query("COMMIT");
    return true;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/** Marks one report as dismissed. False when it is not open. */
export async function dismissProfileReport(reportId: string, adminId: string): Promise<boolean> {
  await ensureSchema();
  const r = await pool.query(
    "UPDATE member_profile_reports SET status = 'dismissed', handled_at = now(), handled_by = $2 WHERE id = $1 AND status = 'open'",
    [reportId, adminId]
  );
  return (r.rowCount ?? 0) > 0;
}
