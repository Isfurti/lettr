import pool, { ensureSchema } from "./db";
import { inferCountry } from "./jobs/places";
import { parseStoredResume } from "./resume-version";
import type { ResumeData } from "./types";

/** What a member is looking for. Built from their resume; it never holds a skill the resume lacks. */
export type SearchProfile = {
  targetTitles: string[];
  skills: string[];
  removedSkills: string[];
  locations: string[];
  countryCode: string | null;
  remoteOk: boolean;
  sourceResumeId: string | null;
};

export const MAX_TITLES = 10;
export const MAX_SKILLS = 60;
export const MAX_LOCATIONS = 10;
const TEXT_MAX = 100;

const clean = (s: unknown): string => (typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "");
const key = (s: string) => s.toLowerCase();

/** Trimmed, no blanks, no repeats (ignoring case), at most `max`, in the order given. */
export function uniqueText(items: unknown[], max: number, maxLen = TEXT_MAX): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const t = Array.from(clean(raw)).slice(0, maxLen).join("");
    if (!t || seen.has(key(t))) continue;
    seen.add(key(t));
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

/** The skills a resume lists, minus the ones the member removed. Nothing else is ever a skill of theirs. */
export function skillsFromResume(resume: ResumeData, removed: string[]): string[] {
  const gone = new Set(removed.map(key));
  return uniqueText(resume.skills ?? [], MAX_SKILLS).filter((s) => !gone.has(key(s)));
}

/** Titles, skills and place read from a resume. Titles are the current role of each job, newest first. */
export function deriveFromResume(resume: ResumeData, memberCountry: string | null): Omit<SearchProfile, "removedSkills" | "sourceResumeId"> {
  const place = clean(resume.contact?.location);
  return {
    targetTitles: uniqueText((resume.experience ?? []).map((e) => e.role), 3),
    skills: skillsFromResume(resume, []),
    locations: place ? uniqueText([place], 1, 200) : [],
    countryCode: inferCountry(place) ?? (memberCountry && /^[A-Z]{2}$/.test(memberCountry) ? memberCountry : null),
    remoteOk: true,
  };
}

type Row = {
  target_titles: string[];
  skills: string[];
  removed_skills: string[];
  locations: string[];
  country_code: string | null;
  remote_ok: boolean;
  source_resume_id: string | null;
};
const toProfile = (r: Row): SearchProfile => ({
  targetTitles: r.target_titles,
  skills: r.skills,
  removedSkills: r.removed_skills,
  locations: r.locations,
  countryCode: r.country_code,
  remoteOk: r.remote_ok,
  sourceResumeId: r.source_resume_id,
});

export async function getSearchProfile(userId: string): Promise<SearchProfile | null> {
  await ensureSchema();
  const r = await pool.query("SELECT * FROM search_profiles WHERE user_id = $1", [userId]);
  return r.rows[0] ? toProfile(r.rows[0]) : null;
}

/** The member's own main resume: the most recently changed one that is not a tailored version. */
async function mainResume(userId: string, preferredId?: string | null): Promise<{ id: string; data: ResumeData } | null> {
  const r = await pool.query(
    `SELECT id, data::text AS data FROM resumes WHERE user_id = $1 AND parent_id IS NULL
     ORDER BY (id = $2) DESC, updated_at DESC LIMIT 1`,
    [userId, preferredId ?? ""]
  );
  if (!r.rows[0]) return null;
  try {
    return { id: r.rows[0].id, data: parseStoredResume(r.rows[0].data) };
  } catch {
    return null;
  }
}

/**
 * The member's profile, built from their resume the first time it is asked for. Returns null when there is
 * no resume to build it from (nothing is stored then).
 */
export async function ensureSearchProfile(userId: string): Promise<SearchProfile | null> {
  const have = await getSearchProfile(userId);
  if (have) return have;
  const resume = await mainResume(userId);
  if (!resume) return null;
  // Read "Suggested off" under a share lock on the member's row: a delete in progress holds that row, so we wait for it
  // and then see the switch, instead of rebuilding the profile it just removed.
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const u = await client.query("SELECT country_code, suggested_off_at FROM users WHERE id = $1 FOR SHARE", [userId]);
    // No such member, or they deleted their job data and have not turned Suggested back on: nothing is built.
    if (!u.rows[0] || u.rows[0].suggested_off_at) {
      await client.query("ROLLBACK");
      return null;
    }
    const d = deriveFromResume(resume.data, u.rows[0].country_code ?? null);
    await client.query(
      `INSERT INTO search_profiles (user_id, target_titles, skills, locations, country_code, remote_ok, source_resume_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (user_id) DO NOTHING`,
      [userId, d.targetTitles, d.skills, d.locations, d.countryCode, d.remoteOk, resume.id]
    );
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
  return getSearchProfile(userId);
}

/**
 * Brings the skills back in line with the resume: a skill the resume no longer lists is dropped, a new one is
 * added, and one the member removed is never added back. Titles, places and the other choices are left as the
 * member set them.
 */
export async function syncSkillsFromResume(userId: string): Promise<SearchProfile | null> {
  await ensureSchema();
  const have = await getSearchProfile(userId);
  if (!have) return ensureSearchProfile(userId);
  const resume = await mainResume(userId, have.sourceResumeId);
  if (!resume) return have;
  // The list of removed skills is read again under the row lock, so a skill the member removes while this runs is not
  // written back.
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const cur = await client.query("SELECT removed_skills FROM search_profiles WHERE user_id = $1 FOR UPDATE", [userId]);
    const skills = skillsFromResume(resume.data, (cur.rows[0]?.removed_skills as string[] | undefined) ?? have.removedSkills);
    await client.query("UPDATE search_profiles SET skills = $2, source_resume_id = $3, updated_at = now() WHERE user_id = $1", [userId, skills, resume.id]);
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
  return getSearchProfile(userId);
}

export type ProfilePatch = {
  targetTitles?: string[];
  locations?: string[];
  countryCode?: string | null;
  remoteOk?: boolean;
  /** Skills to take out. A skill can only be removed, never added by hand: it comes from the resume. */
  removeSkills?: string[];
};

/** Applies the member's edits. Returns null when they have no profile. */
export async function updateSearchProfile(userId: string, patch: ProfilePatch): Promise<SearchProfile | null> {
  await ensureSchema();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const cur = await client.query("SELECT * FROM search_profiles WHERE user_id = $1 FOR UPDATE", [userId]);
    if (!cur.rows[0]) {
      await client.query("ROLLBACK");
      return null;
    }
    const p = toProfile(cur.rows[0]);
    let skills = p.skills;
    let removed = p.removedSkills;
    if (patch.removeSkills?.length) {
      const drop = new Set(patch.removeSkills.map((s) => key(clean(s))));
      const hit = skills.filter((s) => drop.has(key(s)));
      skills = skills.filter((s) => !drop.has(key(s)));
      removed = uniqueText([...removed, ...hit.map(key)], 500);
    }
    await client.query(
      `UPDATE search_profiles SET target_titles = $2, locations = $3, country_code = $4, remote_ok = $5, skills = $6, removed_skills = $7, updated_at = now()
       WHERE user_id = $1`,
      [
        userId,
        patch.targetTitles ? uniqueText(patch.targetTitles, MAX_TITLES) : p.targetTitles,
        patch.locations ? uniqueText(patch.locations, MAX_LOCATIONS, 200) : p.locations,
        patch.countryCode === undefined ? p.countryCode : patch.countryCode,
        patch.remoteOk ?? p.remoteOk,
        skills,
        removed,
      ]
    );
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
  return getSearchProfile(userId);
}
