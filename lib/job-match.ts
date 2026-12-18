import pool, { ensureSchema } from "./db";
import { getSearchProfile } from "./search-profile";
import { MAX_SKILLS_COMPARED, MIN_SKILLS_TO_COMPARE } from "./job-match-rules";

export type SkillTick = { name: string; have: boolean };
export type YourMatch = { have: number; of: number; skills: SkillTick[] };

/** "sql" → "SQL", "python" → "Python": job skills are stored in lower case, so short ones read as acronyms. */
export function prettySkill(s: string): string {
  const t = s.trim();
  if (t.length <= 3) return t.toUpperCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/**
 * Which of a job's first five skills the member's resume already lists. Null when there is nothing honest to say:
 * the job names fewer than three skills, or the member has no skills on their profile. A skill counts only when
 * the resume lists it; nothing is guessed.
 */
export function matchSkills(jobSkills: string[], mySkills: string[]): YourMatch | null {
  const top = jobSkills.slice(0, MAX_SKILLS_COMPARED);
  if (top.length < MIN_SKILLS_TO_COMPARE || mySkills.length === 0) return null;
  const mine = new Map(mySkills.map((s) => [s.toLowerCase(), s]));
  const skills = top.map((t) => {
    const own = mine.get(t.toLowerCase());
    return { name: own ?? prettySkill(t), have: own !== undefined };
  });
  return { have: skills.filter((s) => s.have).length, of: skills.length, skills };
}

/** The member's match for one listed job. Null when the job is not listed or there is nothing honest to say. */
export async function yourMatch(userId: string, slug: string, now = new Date()): Promise<YourMatch | null> {
  await ensureSchema();
  const r = await pool.query(
    "SELECT skill_tokens FROM jobs WHERE slug = $1 AND status = 'active' AND expires_at > $2",
    [slug, now]
  );
  if (!r.rows[0]) return null;
  const profile = await getSearchProfile(userId);
  if (!profile) return null;
  return matchSkills(r.rows[0].skill_tokens ?? [], profile.skills);
}
