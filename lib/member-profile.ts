import { randomBytes, randomUUID } from "node:crypto";
import pool, { ensureSchema } from "./db";
import { ADULT_AGE, ageOn, todayInIndia } from "./age";
import { parseStoredResume } from "./resume-version";
import type { ResumeData } from "./types";
import { cleanUrl, contentFromResume, contentToResumeData, parseContent, type ProfileContent } from "./profile-content";

/**
 * Member profile pages (/p/[slug]): what a member chose to share (their own text, or a resume until they write it), with phone and email only if they
 * switched those on, shown only to other signed-in members
 * and never to search engines. The page, the resume download and the admin list all go through this file, so the
 * visibility rule exists in one place.
 */

export { REPORT_REASONS, REPORT_REASON_LABELS, type ReportReason } from "./report-reasons";
import { type ReportReason } from "./report-reasons";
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
  /** The member's own written content; NULL until they first save or import, and then the page is drawn from the resume. */
  content: ProfileContent | null;
  /** Goes up by one on every content save; the editor sends the number it loaded with. */
  content_version: number;
  show_phone: boolean;
  show_email: boolean;
  /** The address the email switch shows. NULL until the member adds one; never the sign-in email. */
  contact_email: string | null;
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
  row: Pick<ProfileRow, "resume_id" | "hidden_at" | "visible_from" | "disabled_at"> & { content?: unknown },
  birthDate: string | null,
  now: Date = new Date()
): Visibility {
  if (row.disabled_at) return { visible: false, reason: "taken_down" };
  if (row.hidden_at) return { visible: false, reason: "hidden" };
  // A profile with its own content does not need a resume; one without both has nothing to show.
  if (!row.resume_id && row.content == null) return { visible: false, reason: "no_resume" };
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
 * to resumes later is left out until someone adds it here. Email and phone start empty; `profileView` fills them from the account when the member switched them on. The city is kept only if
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
    ...(data.projects ? { projects: data.projects.map((p) => (opts.forDownload || !links ? { ...p, link: undefined } : { ...p, link: cleanUrl(p.link) ?? undefined })) } : {}),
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

export type ProfileLink = { label: string; url: string };

export type PublicProfile = {
  slug: string;
  userId: string;
  headline: string;
  resume: SharedResume;
  /** Links the member wrote for the page (own-content profiles). Empty unless they switched links on, and never in the download. */
  links: ProfileLink[];
  template: string;
  showCity: boolean;
  showLinks: boolean;
};

export type LoadedProfile =
  | { status: "not_found" }
  | { status: "ok"; profile: PublicProfile; isOwner: boolean; visibility: Visibility };

export type ProfileUser = { name: string | null; phone: string | null };

/**
 * The one place that decides what a profile shows, for the page AND the visitor's PDF, so they can never disagree. While `content` is
 * NULL it is the chosen resume through the allow-list (as before); otherwise it is the member's own content. Phone comes from the account and email from the
 * member's contact address, each only when switched on. Links are never in the PDF. `forDownload` is the only difference between the two.
 */
export function profileView(
  row: Pick<ProfileRow, "content" | "show_city" | "show_links" | "show_phone" | "show_email" | "contact_email">,
  resumeData: ResumeData | null,
  user: ProfileUser,
  forDownload: boolean
): { resume: SharedResume; links: ProfileLink[] } | null {
  let resume: SharedResume;
  let links: ProfileLink[] = [];
  if (row.content != null) {
    const name = (user.name ?? "").trim() || resumeData?.contact?.fullName || "";
    resume = sharedResume(contentToResumeData(row.content, name), { showCity: row.show_city, showLinks: row.show_links, forDownload });
    if (row.show_links && !forDownload) links = row.content.links;
  } else {
    if (!resumeData) return null;
    resume = sharedResume(resumeData, { showCity: row.show_city, showLinks: row.show_links, forDownload });
  }
  if (row.show_phone && user.phone?.trim()) resume.contact.phone = user.phone.trim();
  // Only the contact address the member added for this purpose; the address they sign in with is never shown.
  if (row.show_email && row.contact_email?.trim()) resume.contact.email = row.contact_email.trim();
  return { resume, links };
}

type Loaded = { row: ProfileRow & { resume_data: string | null; resume_template: string | null }; user: ProfileUser; data: ResumeData | null; isOwner: boolean; visibility: Visibility };

/**
 * Finds a profile for a viewer. Anyone but the owner gets null for a profile that is not visible, so nothing ever says
 * whether a hidden address exists. The owner gets their own profile either way, to check it.
 */
async function loadFor(slug: string, viewerId: string, now: Date): Promise<Loaded | null> {
  if (!SLUG_PATTERN.test(slug)) return null;
  await ensureSchema();
  const r = await pool.query(
    `SELECT p.*, r.data::text AS resume_data, r.template AS resume_template, u.name AS user_name, u.phone AS user_phone
       FROM member_profiles p
       JOIN users u ON u.id = p.user_id
       LEFT JOIN resumes r ON r.id = p.resume_id AND r.user_id = p.user_id
      WHERE p.slug = $1`,
    [slug]
  );
  const row = r.rows[0] as (ProfileRow & { resume_data: string | null; resume_template: string | null; user_name: string | null; user_phone: string | null }) | undefined;
  if (!row) return null;
  const isOwner = row.user_id === viewerId;
  const visibility = profileVisibility(row, await birthDateOf(row.user_id), now);
  if (!visibility.visible && !isOwner) return null;
  // Nothing to draw: no resume and no content of its own.
  if (!row.resume_data && row.content == null) return null;
  try {
    const data = row.resume_data ? parseStoredResume(row.resume_data) : null;
    return { row, user: { name: row.user_name, phone: row.user_phone }, data, isOwner, visibility };
  } catch {
    // A resume that cannot be read still leaves the member's own content showable.
    if (row.content == null) return null;
    return { row, user: { name: row.user_name, phone: row.user_phone }, data: null, isOwner, visibility };
  }
}

/** What the profile page shows. */
export async function loadProfile(slug: string, viewerId: string, now: Date = new Date()): Promise<LoadedProfile> {
  const l = await loadFor(slug, viewerId, now);
  if (!l) return { status: "not_found" };
  const view = profileView(l.row, l.data, l.user, false);
  if (!view) return { status: "not_found" };
  return {
    status: "ok",
    isOwner: l.isOwner,
    visibility: l.visibility,
    profile: {
      slug: l.row.slug,
      userId: l.row.user_id,
      headline: l.row.headline,
      resume: view.resume,
      links: view.links,
      template: l.row.resume_template ?? "classic",
      showCity: l.row.show_city,
      showLinks: l.row.show_links,
    },
  };
}

/** What the resume download holds: the same fields as the page (phone and email only if switched on), and never any link. */
export async function loadProfileForDownload(slug: string, viewerId: string, now: Date = new Date()): Promise<{ resume: SharedResume; template: string } | null> {
  const l = await loadFor(slug, viewerId, now);
  if (!l) return null;
  const view = profileView(l.row, l.data, l.user, true);
  if (!view) return null;
  return { resume: view.resume, template: l.row.resume_template ?? "classic" };
}

/** Whether the account has a phone number (Settings → Account), which is what the phone switch would show. */
export async function getContactSources(userId: string): Promise<{ hasPhone: boolean }> {
  await ensureSchema();
  const r = await pool.query("SELECT phone FROM users WHERE id = $1", [userId]);
  return { hasPhone: Boolean((r.rows[0]?.phone as string | null | undefined)?.trim()) };
}

/** One of the member's own resumes (never a tailored copy) as data, or null. The ownership check lives here, for the editor and the import. */
export async function getOwnResumeData(userId: string, resumeId: string): Promise<ResumeData | null> {
  await ensureSchema();
  const r = await pool.query("SELECT data::text AS data FROM resumes WHERE id = $1 AND user_id = $2 AND parent_id IS NULL", [resumeId, userId]);
  if (!r.rows[0]) return null;
  try {
    return parseStoredResume(r.rows[0].data);
  } catch {
    return null;
  }
}

/** What the editor starts from: the saved content, or (before the first save) the chosen resume's sections with the resume's city. */
export async function getEditorContent(userId: string, profile: ProfileRow | null): Promise<{ content: ProfileContent; fromResume: boolean; version: number } | null> {
  if (!profile) return null;
  const version = profile.content_version ?? 0;
  if (profile.content != null) return { content: profile.content, fromResume: false, version };
  const data = profile.resume_id ? await getOwnResumeData(userId, profile.resume_id) : null;
  if (!data) return null;
  const c = contentFromResume(data);
  const city = (data.contact?.location ?? "").trim();
  const checked = parseContent({ ...c, city });
  return { content: checked.ok ? checked.content : c, fromResume: true, version };
}

/* ---------- Writing ---------- */

export type ProfilePatch = { resumeId?: string; headline?: string; showCity?: boolean; showLinks?: boolean; showPhone?: boolean; showEmail?: boolean; contactEmail?: string | null; hidden?: boolean };
export type SaveResult = { ok: true; profile: ProfileRow; created: boolean } | { ok: false; error: "no_resume" | "bad_resume" | "birth_date_needed" | "under_18" | "contact_email_needed" | "bad_contact_email" };

/**
 * A contact address as stored: trimmed, lower case, one plain address of letters, digits and the usual symbols (no spaces, control or
 * invisible characters, no brackets or quotes). Null for blank; undefined when it is not an address.
 */
const EMAIL_LOCAL = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const EMAIL_DOMAIN = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24}$/;
export function cleanContactEmail(raw: string | null): string | null | undefined {
  if (raw == null) return null;
  const e = raw.trim().toLowerCase();
  if (!e) return null;
  const at = e.lastIndexOf("@");
  if (e.length > 254 || at < 1 || at > 64) return undefined;
  return EMAIL_LOCAL.test(e.slice(0, at)) && EMAIL_DOMAIN.test(e.slice(at + 1)) ? e : undefined;
}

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

    let contactEmail: string | null | undefined;
    if (patch.contactEmail !== undefined) {
      contactEmail = cleanContactEmail(patch.contactEmail);
      // Hiding is always allowed: a bad address sent with the switch going off is simply not saved.
      if (contactEmail === undefined && patch.showEmail !== false) {
        await client.query("ROLLBACK");
        return { ok: false, error: "bad_contact_email" };
      }
    }
    // The email switch shows only the member's contact address, so it cannot be on without one.
    if (patch.showEmail === true && !(patch.contactEmail === undefined ? have?.contact_email : contactEmail)) {
      await client.query("ROLLBACK");
      return { ok: false, error: "contact_email_needed" };
    }

    // Showing a phone or email needs a known date of birth showing 18 or over; hiding them is always allowed. Checked here, not only on the page.
    if (patch.showPhone === true || patch.showEmail === true) {
      const dob = await client.query("SELECT to_char(birth_date, 'YYYY-MM-DD') AS b FROM users WHERE id = $1", [userId]);
      const b = dob.rows[0]?.b as string | null | undefined;
      if (!b) {
        await client.query("ROLLBACK");
        return { ok: false, error: "birth_date_needed" };
      }
      if (ageOn(b, todayInIndia(now)) < ADULT_AGE) {
        await client.query("ROLLBACK");
        return { ok: false, error: "under_18" };
      }
    }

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
        `INSERT INTO member_profiles (user_id, resume_id, slug, headline, show_city, show_links, show_phone, show_email, contact_email, hidden_at, visible_from)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
        [userId, resumeId, newSlug(), cleanHeadline(patch.headline ?? ""), patch.showCity ?? false, patch.showLinks ?? false, patch.showPhone ?? false, patch.showEmail ?? false, contactEmail ?? null, patch.hidden ? now : null, now]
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
      if (patch.showPhone !== undefined) set("show_phone", patch.showPhone);
      if (contactEmail !== undefined) set("contact_email", contactEmail);
      // Taking the address away turns the switch off with it, so nothing is left switched on that shows nothing.
      if (patch.showEmail !== undefined) set("show_email", patch.showEmail);
      else if (contactEmail === null) set("show_email", false);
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

export type SaveContentResult = { ok: true; content: ProfileContent; version: number } | { ok: false; error: "invalid" | "no_profile" | "taken_down" | "changed"; message?: string };

/**
 * Saves what the member wrote for their page (the whole content, checked against the strict rules). Needs an existing profile, and a profile an
 * admin took down cannot be edited. `version` is the number the editor loaded with: if the content was saved since (another tab), nothing is
 * overwritten and the answer is "changed". From the first save on, the page is drawn from this content and no longer from the resume.
 */
export async function saveContent(userId: string, raw: unknown, version: number): Promise<SaveContentResult> {
  const checked = parseContent(raw);
  if (!checked.ok) return { ok: false, error: "invalid", message: checked.error };
  await ensureSchema();
  const r = await pool.query(
    `UPDATE member_profiles SET content = $2::jsonb, content_version = content_version + 1, updated_at = now()
      WHERE user_id = $1 AND disabled_at IS NULL AND content_version = $3 RETURNING content_version`,
    [userId, JSON.stringify(checked.content), version]
  );
  if (r.rowCount) return { ok: true, content: checked.content, version: r.rows[0].content_version as number };
  const have = await pool.query("SELECT disabled_at FROM member_profiles WHERE user_id = $1", [userId]);
  if (!have.rowCount) return { ok: false, error: "no_profile" };
  return { ok: false, error: have.rows[0].disabled_at ? "taken_down" : "changed" };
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
