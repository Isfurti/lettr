import pool, { ensureSchema } from "./db";

/**
 * What the jobs feature holds about a member, for "Download my job data" and "Delete all my job data" (task 18).
 *
 * Covered, because each is a table or column the jobs feature added: the search profile, Suggested / dismissed / saved
 * matches, job alerts, the jobs the member reported (on delete the report stays for the count, with the link to the member cleared), the member's profile page, and the date of birth (export only: it goes with the account).
 *
 * NOT covered, by decision: the tracker (applications, saved-job snapshots) and resumes, including tailored copies. They
 * are older features with their own delete buttons. Reports other members made about a profile also stay: they are a
 * record kept for moderation and hold the reporter's email, which is not this member's data.
 */

type Iso = string | null;
const iso = (d: unknown): Iso => (d instanceof Date ? d.toISOString() : d == null ? null : String(d));

export type JobDataExport = {
  exportedAt: string;
  suggestedJobsOn: boolean;
  dateOfBirth: string | null;
  searchProfile: {
    targetTitles: string[];
    skills: string[];
    removedSkills: string[];
    locations: string[];
    countryCode: string | null;
    remoteOk: boolean;
    updatedAt: Iso;
  } | null;
  jobMatches: {
    state: string;
    jobTitle: string;
    company: string;
    jobPage: string;
    score: number;
    matchedTerms: unknown;
    suggestedOn: string | null;
    createdAt: Iso;
    actedAt: Iso;
  }[];
  jobAlerts: { search: unknown; frequency: string; paused: boolean; lastSentAt: Iso; createdAt: Iso }[];
  jobReports: { jobTitle: string; company: string; jobPage: string; reason: string; reportedAt: Iso }[];
  profilePage: {
    address: string;
    headline: string;
    showCity: boolean;
    showLinks: boolean;
    showPhone: boolean;
    showEmail: boolean;
    contactEmail: string | null;
    /** What the member wrote for the page, or null while the page is drawn from the resume. */
    content: unknown;
    hiddenByMember: boolean;
    takenDown: boolean;
    visibleFrom: Iso;
    createdAt: Iso;
  } | null;
};

/** Everything above for one member, as plain data. Never includes tokens, hashes or other members' details. */
export async function exportJobData(userId: string, now: Date = new Date()): Promise<JobDataExport | null> {
  await ensureSchema();
  // One snapshot: all five reads see the same moment, even if the member changes something while this runs.
  const client = await pool.connect();
  let u, sp, matches, alerts, prof, reports;
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    u = await client.query("SELECT to_char(birth_date, 'YYYY-MM-DD') AS birth_date, suggested_off_at FROM users WHERE id = $1", [userId]);
    if (!u.rows[0]) {
      await client.query("ROLLBACK");
      return null;
    }
    sp = await client.query("SELECT * FROM search_profiles WHERE user_id = $1", [userId]);
    matches = await client.query(
      `SELECT m.state, m.score, m.matched_terms, to_char(m.suggested_on, 'YYYY-MM-DD') AS suggested_on, m.created_at, m.acted_at, j.title, j.company_name, j.slug
         FROM job_matches m JOIN jobs j ON j.id = m.job_id WHERE m.user_id = $1 ORDER BY m.created_at DESC, m.id`,
      [userId]
    );
    alerts = await client.query("SELECT query, frequency, paused_at, last_sent_at, created_at FROM job_alerts WHERE user_id = $1 ORDER BY created_at, id", [userId]);
    prof = await client.query("SELECT * FROM member_profiles WHERE user_id = $1", [userId]);
    reports = await client.query(
      `SELECT r.reason, r.created_at, j.title, j.company_name, j.slug
         FROM job_reports r JOIN jobs j ON j.id = r.job_id WHERE r.user_id = $1 ORDER BY r.created_at DESC, r.id`,
      [userId]
    );
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
  const s = sp.rows[0];
  const p = prof.rows[0];
  return {
    exportedAt: now.toISOString(),
    suggestedJobsOn: !u.rows[0].suggested_off_at,
    dateOfBirth: u.rows[0].birth_date ?? null,
    searchProfile: s
      ? {
          targetTitles: s.target_titles,
          skills: s.skills,
          removedSkills: s.removed_skills,
          locations: s.locations,
          countryCode: s.country_code,
          remoteOk: s.remote_ok,
          updatedAt: iso(s.updated_at),
        }
      : null,
    jobMatches: matches.rows.map((m) => ({
      state: m.state,
      jobTitle: m.title,
      company: m.company_name,
      jobPage: `/jobs/${m.slug}`,
      score: m.score,
      matchedTerms: m.matched_terms,
      suggestedOn: (m.suggested_on as string | null) ?? null, // formatted in SQL: a DATE read through a JS Date shifts by the server's time zone
      createdAt: iso(m.created_at),
      actedAt: iso(m.acted_at),
    })),
    jobAlerts: alerts.rows.map((a) => ({
      search: a.query,
      frequency: a.frequency,
      paused: Boolean(a.paused_at),
      lastSentAt: iso(a.last_sent_at),
      createdAt: iso(a.created_at),
    })),
    jobReports: reports.rows.map((r) => ({
      jobTitle: r.title,
      company: r.company_name,
      jobPage: `/jobs/${r.slug}`,
      reason: r.reason,
      reportedAt: iso(r.created_at),
    })),
    profilePage: p
      ? {
          address: `/p/${p.slug}`,
          headline: p.headline,
          showCity: p.show_city,
          showLinks: p.show_links,
          showPhone: p.show_phone,
          showEmail: p.show_email,
          contactEmail: p.contact_email ?? null,
          content: p.content ?? null,
          hiddenByMember: Boolean(p.hidden_at),
          takenDown: Boolean(p.disabled_at),
          visibleFrom: iso(p.visible_from),
          createdAt: iso(p.created_at),
        }
      : null,
  };
}

export type DeleteJobDataResult = { searchProfile: number; jobMatches: number; jobAlerts: number; jobReports: number; profilePage: number };

/**
 * Empties every jobs table for this member, in one transaction, and turns Suggested jobs off so nothing is rebuilt
 * from the resume behind their back. Safe to repeat.
 *
 * A profile page an admin took down is not removed but emptied (no resume, no headline, nothing shown) and kept hidden,
 * because deleting the row would let the member make a new page that starts visible. Its random address stays reserved.
 */
export async function deleteAllJobData(userId: string, now: Date = new Date()): Promise<DeleteJobDataResult | null> {
  await ensureSchema();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const lock = await client.query("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", [userId]);
    if (!lock.rowCount) {
      await client.query("ROLLBACK");
      return null;
    }
    const sp = await client.query("DELETE FROM search_profiles WHERE user_id = $1", [userId]);
    const jm = await client.query("DELETE FROM job_matches WHERE user_id = $1", [userId]);
    const ja = await client.query("DELETE FROM job_alerts WHERE user_id = $1", [userId]);
    // A report is kept for the count (it may be a scam warning for other members), but no longer points at this member.
    const jr = await client.query("UPDATE job_reports SET user_id = NULL WHERE user_id = $1", [userId]);
    const gone = await client.query("DELETE FROM member_profiles WHERE user_id = $1 AND disabled_at IS NULL", [userId]);
    const emptied = await client.query(
      `UPDATE member_profiles SET resume_id = NULL, headline = '', show_city = false, show_links = false, show_phone = false, show_email = false, contact_email = NULL, content = NULL, hidden_at = COALESCE(hidden_at, $2),
              visible_from = NULL, notice_sent_at = NULL, updated_at = $2
        WHERE user_id = $1 AND disabled_at IS NOT NULL`,
      [userId, now]
    );
    await client.query("UPDATE users SET suggested_off_at = COALESCE(suggested_off_at, $2), job_data_deleted_at = $2 WHERE id = $1", [userId, now]);
    await client.query("COMMIT");
    return {
      searchProfile: sp.rowCount ?? 0,
      jobMatches: jm.rowCount ?? 0,
      jobAlerts: ja.rowCount ?? 0,
      jobReports: jr.rowCount ?? 0,
      profilePage: (gone.rowCount ?? 0) + (emptied.rowCount ?? 0),
    };
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/** Whether Suggested jobs are switched off for this member (they deleted their job data and have not turned it back on). */
export async function suggestedJobsOff(userId: string): Promise<boolean> {
  await ensureSchema();
  const r = await pool.query("SELECT suggested_off_at FROM users WHERE id = $1", [userId]);
  return Boolean(r.rows[0]?.suggested_off_at);
}

/** Turns Suggested jobs back on. The search profile is built from the resume the next time the tracker opens. */
export async function setSuggestedJobsOn(userId: string): Promise<boolean> {
  await ensureSchema();
  const r = await pool.query("UPDATE users SET suggested_off_at = NULL WHERE id = $1", [userId]);
  return (r.rowCount ?? 0) > 0;
}

/** Switches Suggested jobs off without deleting anything: no new matches are made and none are shown. Turning it back on is setSuggestedJobsOn. */
export async function setSuggestedJobsOff(userId: string): Promise<boolean> {
  await ensureSchema();
  const r = await pool.query("UPDATE users SET suggested_off_at = COALESCE(suggested_off_at, now()) WHERE id = $1", [userId]);
  return (r.rowCount ?? 0) > 0;
}
