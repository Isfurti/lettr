import { createHash } from "node:crypto";
import pool, { ensureSchema, getUserById } from "./db";
import { keywordsFoundIn } from "./ats-score";
import { PLAN_LIMITS, limitTier } from "./limits";
import { getSearchProfile, syncSkillsFromResume, type SearchProfile } from "./search-profile";
import { todayInIndia } from "./age";

/** The daily matching runs in this many scheduled calls, because one call has a time limit. */
export const MATCH_SLICES = 3;
/** Most new Suggested jobs one member gets in a day, even on a plan with no limit. */
export const MATCH_HARD_CAP = 50;
/** A Suggested job nobody acts on disappears from the column after this many days. */
export const SUGGESTED_DAYS = 14;
const CANDIDATES = 300;
/** Only the start of a job post is read when scoring; the rest adds cost, not accuracy. */
const TEXT_CHARS = 6000;

/** Words in a job title that say nothing about the kind of work. */
const TITLE_STOP = new Set(["the", "and", "for", "of", "in", "at", "to", "an", "senior", "junior", "sr", "jr", "intern", "trainee"]);

/** The words of the member's target titles worth looking for in a job. */
export function titleWords(titles: string[]): string[] {
  const out = new Set<string>();
  for (const t of titles) for (const w of t.toLowerCase().match(/[a-z0-9+#.]{3,}/g) ?? []) if (!TITLE_STOP.has(w)) out.add(w.replace(/^\.+|\.+$/g, ""));
  return [...out].filter((w) => w.length >= 3).slice(0, 20);
}

/** Stable: a member stays in the same slice. */
export function memberSlice(userId: string, slices = MATCH_SLICES): number {
  return createHash("sha1").update(userId).digest().readUInt32BE(0) % slices;
}

/** The given India date, a number of days earlier or later (both "YYYY-MM-DD"). */
export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

type Candidate = { id: string; title: string; description_text: string | null; first_seen_at: Date };

/** The newest listed jobs that pass the cheap filter: right country, remote preference, a word in common. */
async function candidates(userId: string, p: SearchProfile, now: Date): Promise<Candidate[]> {
  const skills = p.skills.map((s) => s.toLowerCase());
  const words = titleWords(p.targetTitles);
  if (!skills.length && !words.length) return [];
  const r = await pool.query(
    `SELECT j.id, j.title, j.description_text, j.first_seen_at
       FROM jobs j
      WHERE j.status = 'active' AND j.expires_at > $1
        AND (j.dedupe_key IS NULL OR NOT EXISTS (
              SELECT 1 FROM jobs d
               WHERE d.dedupe_key = j.dedupe_key AND d.status = 'active' AND d.expires_at > $1
                 AND (d.first_seen_at, d.id) < (j.first_seen_at, j.id)))
        AND NOT EXISTS (SELECT 1 FROM job_matches m WHERE m.user_id = $2 AND m.job_id = j.id)
        AND NOT EXISTS (SELECT 1 FROM job_applications a WHERE a.user_id = $2 AND a.job_id = j.id)
        AND ($3::text IS NULL OR j.country_code = $3 OR (j.country_code IS NULL AND j.remote))
        AND ($4::boolean OR NOT j.remote)
        AND (j.skill_tokens && $5::text[] OR j.title ILIKE ANY($6::text[]))
      ORDER BY j.first_seen_at DESC, j.id
      LIMIT ${CANDIDATES}`,
    [now, userId, p.countryCode, p.remoteOk, skills, words.map((w) => `%${likeEscape(w)}%`)]
  );
  return r.rows;
}

export type MatchOutcome = { suggested: number; reason?: "no_profile" | "no_user" | "limit_reached" | "nothing_new" };

/**
 * Builds today's Suggested jobs for one member. Only a member who has a search profile is matched, and only
 * from the skills their resume lists (minus any they removed). A job they dismissed, saved, tracked or were
 * already shown is never picked, and the plan's daily limit counts the India calendar day.
 */
export async function matchMember(userId: string, now = new Date()): Promise<MatchOutcome> {
  await ensureSchema();
  const user = await getUserById(userId);
  if (!user) return { suggested: 0, reason: "no_user" };
  if (!(await getSearchProfile(userId))) return { suggested: 0, reason: "no_profile" };
  const profile = await syncSkillsFromResume(userId);
  if (!profile) return { suggested: 0, reason: "no_profile" }; // deleted (or Suggested switched off) while this ran

  const today = todayInIndia(now);
  const cap = Math.min(PLAN_LIMITS[limitTier(user)].suggestedPerDay, MATCH_HARD_CAP);
  const usedToday = async (q: { query: typeof pool.query }) =>
    Number((await q.query("SELECT count(*)::int AS n FROM job_matches WHERE user_id = $1 AND suggested_on = $2", [userId, today])).rows[0].n);
  if ((await usedToday(pool)) >= cap) return { suggested: 0, reason: "limit_reached" };

  const jobs = await candidates(userId, profile, now);
  const tw = titleWords(profile.targetTitles);
  const scored = jobs
    .map((j) => {
      const text = `${j.title}\n${(j.description_text ?? "").slice(0, TEXT_CHARS)}`;
      const terms = [...new Set([...keywordsFoundIn(profile.skills, text), ...keywordsFoundIn(tw, text)].map((t) => t.toLowerCase()))];
      return { id: j.id, seen: j.first_seen_at.getTime(), terms };
    })
    .filter((j) => j.terms.length > 0)
    .sort((a, b) => b.terms.length - a.terms.length || b.seen - a.seen);
  if (!scored.length) return { suggested: 0, reason: "nothing_new" };

  // Count and insert under a lock on the member's row, so two overlapping runs cannot pass the limit together.
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const locked = await client.query("SELECT suggested_off_at FROM users WHERE id = $1 FOR UPDATE", [userId]);
    // The member may have deleted their job data while this run was scoring: check again now that we hold the lock.
    if (!locked.rows[0] || locked.rows[0].suggested_off_at || !(await client.query("SELECT 1 FROM search_profiles WHERE user_id = $1", [userId])).rowCount) {
      await client.query("ROLLBACK");
      return { suggested: 0, reason: "no_profile" };
    }
    let room = cap - (await usedToday(client));
    let added = 0;
    for (const j of scored) {
      if (room <= 0) break;
      const r = await client.query(
        `INSERT INTO job_matches (id, user_id, job_id, score, matched_terms, state, suggested_on)
         VALUES (gen_random_uuid()::text, $1, $2, $3, $4, 'suggested', $5)
         ON CONFLICT (user_id, job_id) DO NOTHING`,
        [userId, j.id, j.terms.length, JSON.stringify(j.terms), today]
      );
      if (r.rowCount) {
        added++;
        room--;
      }
    }
    await client.query("COMMIT");
    return { suggested: added };
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export type MatchSliceResult = { members: number; suggested: number; failed: number; skipped: number; elapsedMs: number };

/**
 * Matches the members of one slice. Members matched longest ago (or never) go first, so a slice that runs out of
 * time never starves the same members. Stops starting new members once `budgetMs` is used. One member failing
 * does not stop the rest.
 */
export async function runMatchSlice(
  slice: number,
  opts: { budgetMs: number; now?: Date; clock?: () => number; onError?: (e: unknown) => void }
): Promise<MatchSliceResult> {
  await ensureSchema();
  const clock = opts.clock ?? Date.now;
  const start = clock();
  const r = await pool.query(
    `SELECT sp.user_id FROM search_profiles sp JOIN users u ON u.id = sp.user_id
      WHERE u.suggested_off_at IS NULL
      ORDER BY (SELECT max(m.suggested_on) FROM job_matches m WHERE m.user_id = sp.user_id) ASC NULLS FIRST, sp.user_id`
  );
  const mine: string[] = r.rows.map((x) => x.user_id).filter((id: string) => memberSlice(id) === slice);
  const out: MatchSliceResult = { members: 0, suggested: 0, failed: 0, skipped: 0, elapsedMs: 0 };
  for (const id of mine) {
    if (clock() - start >= opts.budgetMs) {
      out.skipped++;
      continue;
    }
    try {
      out.suggested += (await matchMember(id, opts.now)).suggested;
      out.members++;
    } catch (e) {
      out.failed++;
      opts.onError?.(e);
    }
  }
  out.elapsedMs = clock() - start;
  return out;
}

export type SuggestedJob = {
  slug: string;
  title: string;
  companyName: string;
  locationText: string | null;
  remote: boolean;
  matchedTerms: string[];
  suggestedOn: string;
  source: string;
  applyUrl: string;
  firstSeenAt: Date;
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
  workMode: string | null;
  skillTokens: string[];
};

/**
 * What the Suggested column shows: still-open jobs suggested in the last 14 days that the member has not acted
 * on, best match first. A job that expired, or sat unacted for 14 days, simply stops being listed.
 */
export async function listSuggested(userId: string, now = new Date()): Promise<SuggestedJob[]> {
  await ensureSchema();
  const today = todayInIndia(now);
  const r = await pool.query(
    `SELECT j.slug, j.title, j.company_name, j.location_text, j.remote, j.source, j.apply_url, j.first_seen_at, j.salary_min, j.salary_max, j.currency, j.work_mode, j.skill_tokens, m.matched_terms, to_char(m.suggested_on, 'YYYY-MM-DD') AS suggested_on
       FROM job_matches m JOIN jobs j ON j.id = m.job_id
      WHERE m.user_id = $1 AND m.state = 'suggested' AND m.suggested_on > $2::date
        AND j.status = 'active' AND j.expires_at > $3
        AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = m.user_id AND u.suggested_off_at IS NOT NULL)
      ORDER BY m.suggested_on DESC, m.score DESC, m.id
      LIMIT 100`,
    [userId, addDays(today, -SUGGESTED_DAYS), now]
  );
  return r.rows.map((x) => ({
    slug: x.slug,
    title: x.title,
    companyName: x.company_name,
    locationText: x.location_text,
    remote: x.remote,
    matchedTerms: x.matched_terms,
    suggestedOn: x.suggested_on,
    source: x.source,
    applyUrl: x.apply_url,
    firstSeenAt: x.first_seen_at,
    salaryMin: x.salary_min ?? null,
    salaryMax: x.salary_max ?? null,
    currency: x.currency ?? null,
    workMode: x.work_mode ?? null,
    skillTokens: x.skill_tokens ?? [],
  }));
}

/** How many Suggested jobs a member has right now: the same rule as listSuggested, counted in the database and without its 100-row limit. */
export async function countSuggested(userId: string, now = new Date()): Promise<number> {
  await ensureSchema();
  const today = todayInIndia(now);
  const r = await pool.query(
    `SELECT COUNT(*)::int AS n
       FROM job_matches m JOIN jobs j ON j.id = m.job_id
      WHERE m.user_id = $1 AND m.state = 'suggested' AND m.suggested_on > $2::date
        AND j.status = 'active' AND j.expires_at > $3
        AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = m.user_id AND u.suggested_off_at IS NOT NULL)`,
    [userId, addDays(today, -SUGGESTED_DAYS), now]
  );
  return r.rows[0].n;
}

/** Dismisses a Suggested job for good. Returns false when it was not a Suggested job of this member. */
export async function dismissSuggested(userId: string, slug: string, now = new Date()): Promise<boolean> {
  await ensureSchema();
  const r = await pool.query(
    `UPDATE job_matches m SET state = 'dismissed', acted_at = CASE WHEN m.state = 'dismissed' THEN m.acted_at ELSE $3 END
       FROM jobs j WHERE j.id = m.job_id AND j.slug = $2 AND m.user_id = $1 AND m.state IN ('suggested', 'dismissed')`,
    [userId, slug, now]
  );
  return (r.rowCount ?? 0) > 0;
}

export type HideResult = "hidden" | "saved" | "missing";

/**
 * Hides any listed job from this member for good: Suggested, New or Latest. A job suggested before is marked dismissed;
 * any other gets a dismissed row, so the feeds leave it out and matching never suggests it. A job the member saved is
 * not hidden by this (they chose to keep it) and answers "saved"; a job that does not exist or is no longer listed
 * answers "missing".
 */
export async function hideJob(userId: string, slug: string, now = new Date()): Promise<HideResult> {
  await ensureSchema();
  const r = await pool.query(
    `INSERT INTO job_matches (id, user_id, job_id, score, matched_terms, state, acted_at)
       SELECT gen_random_uuid()::text, $1, j.id, 0, '[]'::jsonb, 'dismissed', $3 FROM jobs j WHERE j.slug = $2 AND j.status = 'active'
     ON CONFLICT (user_id, job_id) DO UPDATE
       SET state = 'dismissed', acted_at = CASE WHEN job_matches.state = 'dismissed' THEN job_matches.acted_at ELSE $3 END
       WHERE job_matches.state IN ('suggested', 'dismissed')
     RETURNING 1`,
    [userId, slug, now]
  );
  if ((r.rowCount ?? 0) > 0) return "hidden";
  const saved = await pool.query(
    "SELECT 1 FROM job_matches m JOIN jobs j ON j.id = m.job_id WHERE m.user_id = $1 AND j.slug = $2 AND m.state = 'saved'",
    [userId, slug]
  );
  return saved.rowCount ? "saved" : "missing";
}
