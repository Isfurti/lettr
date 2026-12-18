import pool, { ensureSchema } from "./db";
import { sendEmail } from "./email";
import { siteUrl } from "./site-url";
import { newSlug } from "./member-profile";
import { ADULT_AGE, ageOn, todayInIndia } from "./age";
import { EMAIL_SIGN_OFF } from "./tagline";

/**
 * The notice that goes to current members before their profile becomes visible, and the batch that makes their
 * profile rows. Nothing here runs by itself: no cron calls it. Task 28 sends it at launch, after Terms and Privacy are
 * live, and only an admin can trigger it. A profile made for a current member has no visible date, which means hidden;
 * the date is set (notice day + 14) in the same step that records the email as sent.
 */

export const NOTICE_DAYS = 14;
const DAY_MS = 86_400_000;

/* ---------- Making the rows ---------- */

export type BackfillResult = { created: number; done: boolean };

/**
 * Makes a hidden profile row for current members who have none: adults (or members who have not given a birth date, who
 * count as adults) with at least one resume of their own. It makes at most `batchSize` rows, so a run stays short; call it
 * again until `done`. Rows start with no visible date, no city, no links and no headline. Safe to run twice.
 */
export async function backfillProfileRows(opts: { batchSize?: number; now?: Date; userIds?: string[] } = {}): Promise<BackfillResult> {
  await ensureSchema();
  const batchSize = Math.max(1, Math.min(opts.batchSize ?? 200, 1000));
  const today = todayInIndia(opts.now ?? new Date());
  const candidates = await pool.query(
    `SELECT u.id AS user_id,
            (SELECT r.id FROM resumes r WHERE r.user_id = u.id AND r.parent_id IS NULL ORDER BY r.updated_at DESC LIMIT 1) AS resume_id,
            to_char(u.birth_date, 'YYYY-MM-DD') AS birth_date
       FROM users u
      WHERE NOT EXISTS (SELECT 1 FROM member_profiles p WHERE p.user_id = u.id)
        AND u.job_data_deleted_at IS NULL
        AND EXISTS (SELECT 1 FROM resumes r WHERE r.user_id = u.id AND r.parent_id IS NULL)
        AND (u.birth_date IS NULL OR u.birth_date <= ($2::date - interval '18 years'))
        AND ($3::text[] IS NULL OR u.id = ANY($3))
      ORDER BY u.created_at, u.id
      LIMIT $1`,
    [batchSize, today, opts.userIds ?? null]
  );
  let created = 0;
  for (const c of candidates.rows as { user_id: string; resume_id: string; birth_date: string | null }[]) {
    if (c.birth_date && ageOn(c.birth_date, today) < ADULT_AGE) continue; // 16 and 17 year olds make their own, and it shows from age 18
    // Re-checked under a share lock on the member's row: a member who deleted their job data after the list above
    // was read (the delete holds that row) gets no new page.
    const r = await pool.query(
      `INSERT INTO member_profiles (user_id, resume_id, slug)
       SELECT u.id, $2, $3 FROM users u WHERE u.id = $1 AND u.job_data_deleted_at IS NULL FOR SHARE OF u
       ON CONFLICT (user_id) DO NOTHING`,
      [c.user_id, c.resume_id, newSlug()]
    );
    created += r.rowCount ?? 0;
  }
  return { created, done: (candidates.rowCount ?? 0) < batchSize };
}

/* ---------- The email ---------- */

export function profileNoticeEmail(p: { visibleOn: string }): { subject: string; text: string } {
  const url = siteUrl();
  return {
    subject: "Your Lettr resume can be seen by other members from " + p.visibleOn,
    text:
      `From ${p.visibleOn}, other signed-in Lettr members can open a profile page made from your resume. Here is what that means.\n\n` +
      `What is shown: your name and the resume content you chose to keep (summary, experience, education, skills). Your photo, date of birth, nationality and visa status are never shown. Your phone number and email are off unless you switch them on (the email is a contact address you add for this, never the one you sign in with), and the same goes for your city and your links.\n\n` +
      `Who can see it: only members who are signed in with a verified email and who have your private link. The link is random, so it cannot be guessed. It is never listed on Google or in any search. Other members can download your resume as a PDF. It follows the same switches and never has links.\n\n` +
      `One thing to check: whatever you typed into your summary and bullet points is shown exactly as you wrote it. If you put a phone number or email address there, take it out if you do not want it seen.\n\n` +
      `To hide your profile, or to choose what it shows, open your profile settings before ${p.visibleOn}:\n${url}/dashboard/profile\n\n` +
      `If you hide it, it stays hidden. You can delete the page at any time, and anyone can report a profile to us.\n\n${EMAIL_SIGN_OFF}`,
  };
}

/* ---------- Who may be emailed ---------- */

export type SendPolicy = { mode: "off" } | { mode: "everyone" } | { mode: "allowlist"; emails: Set<string> };

/**
 * The rule that stops staging from emailing real members. Sending needs PROFILE_NOTICES=send. On production it goes to
 * every member. Anywhere else (previews, staging, a laptop) it goes only to the addresses in NOTICE_TEST_RECIPIENTS,
 * comma separated, and to nobody if that is empty.
 */
export function sendPolicy(env: Record<string, string | undefined> = process.env): SendPolicy {
  if ((env.PROFILE_NOTICES ?? "").trim().toLowerCase() !== "send") return { mode: "off" };
  if ((env.VERCEL_ENV ?? "").trim().toLowerCase() === "production") return { mode: "everyone" };
  const emails = new Set((env.NOTICE_TEST_RECIPIENTS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean));
  return { mode: "allowlist", emails };
}

/* ---------- Finding who is due, and sending ---------- */

type Due = { user_id: string; email: string; birth_date: string | null };

/**
 * Members whose profile is waiting for its notice. When `eligible` is given, members who would be skipped anyway (under
 * 18, or an address the policy blocks) are left out in the query itself: otherwise they would sit at the front of the
 * queue for ever and a run with a small limit would never reach anyone after them.
 */
async function dueMembers(limit: number, eligible?: { today: string; emails: string[] | null }): Promise<Due[]> {
  const r = await pool.query(
    `SELECT p.user_id, u.email, to_char(u.birth_date, 'YYYY-MM-DD') AS birth_date
       FROM member_profiles p JOIN users u ON u.id = p.user_id
      WHERE p.notice_sent_at IS NULL AND p.visible_from IS NULL
        AND p.hidden_at IS NULL AND p.disabled_at IS NULL AND p.resume_id IS NOT NULL
        AND ($2::date IS NULL OR u.birth_date IS NULL OR u.birth_date <= ($2::date - interval '18 years'))
        AND ($3::text[] IS NULL OR lower(u.email) = ANY($3))
      ORDER BY p.created_at, p.user_id
      LIMIT $1`,
    [limit, eligible?.today ?? null, eligible?.emails ?? null]
  );
  return r.rows as Due[];
}

export type NoticePreview = { waiting: number; wouldSend: number; blocked: number; policy: SendPolicy["mode"]; /** Claimed by a run that died before it finished. Hidden, never emailed twice, so left alone: look at them by hand. */ stuck: number };

/** Counts only. Sends nothing and changes nothing. */
export async function previewProfileNotices(opts: { now?: Date; env?: Record<string, string | undefined> } = {}): Promise<NoticePreview> {
  await ensureSchema();
  const policy = sendPolicy(opts.env);
  const today = todayInIndia(opts.now ?? new Date());
  let wouldSend = 0;
  let waiting = 0;
  for (const m of await dueMembers(100_000)) {
    if (m.birth_date && ageOn(m.birth_date, today) < ADULT_AGE) continue;
    waiting++;
    if (policy.mode === "everyone" || (policy.mode === "allowlist" && policy.emails.has(m.email.toLowerCase()))) wouldSend++;
  }
  const stuck = (await pool.query("SELECT count(*)::int AS n FROM member_profiles WHERE notice_sent_at IS NOT NULL AND visible_from IS NULL")).rows[0].n as number;
  return { waiting, wouldSend, blocked: waiting - wouldSend, policy: policy.mode, stuck };
}

export type SendResult = { sent: number; skipped: number; failed: number; policy: SendPolicy["mode"] };

/** Most members one run will email, and how long it keeps going. A run that is cut off is simply run again. */
export const MAX_NOTICES_PER_RUN = 200;
const RUN_BUDGET_MS = 100_000;

/**
 * Sends the notice to members whose profile has no date yet, at most `limit` per call, and records the visible date
 * (notice day + 14 days) as it does. A member is claimed before the email goes, so two runs can never email the same
 * person twice; if the email fails the claim is undone and they are tried again next time. Members who hid their
 * profile, were taken down, are under 18 or whose address the policy blocks get nothing and no date.
 */
export async function sendProfileNotices(opts: {
  limit?: number;
  now?: Date;
  env?: Record<string, string | undefined>;
  send?: typeof sendEmail;
} = {}): Promise<SendResult> {
  await ensureSchema();
  const policy = sendPolicy(opts.env);
  const out: SendResult = { sent: 0, skipped: 0, failed: 0, policy: policy.mode };
  if (policy.mode === "off") return out;
  const now = opts.now ?? new Date();
  const today = todayInIndia(now);
  const send = opts.send ?? sendEmail;
  const visibleFrom = new Date(now.getTime() + NOTICE_DAYS * DAY_MS);
  const visibleOn = visibleFrom.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
  const msg = profileNoticeEmail({ visibleOn });

  const started = Date.now();
  const due = await dueMembers(Math.max(1, Math.min(opts.limit ?? 50, MAX_NOTICES_PER_RUN)), {
    today,
    emails: policy.mode === "allowlist" ? [...policy.emails] : null,
  });
  for (const m of due) {
    if (Date.now() - started > RUN_BUDGET_MS) break; // out of time: the rest wait for the next run
    const allowed = policy.mode === "everyone" || policy.emails.has(m.email.toLowerCase());
    if (!allowed || (m.birth_date && ageOn(m.birth_date, today) < ADULT_AGE)) {
      out.skipped++;
      continue;
    }
    // Step 1: claim. Only notice_sent_at is set, so if the run dies from here on, the profile stays hidden (no date) and
    // the member is never emailed twice. Step 2: after the email has really gone, give the profile its visible date.
    const claim = await pool.query(
      `UPDATE member_profiles SET notice_sent_at = $2, updated_at = now()
        WHERE user_id = $1 AND notice_sent_at IS NULL AND visible_from IS NULL AND hidden_at IS NULL AND disabled_at IS NULL`,
      [m.user_id, now]
    );
    if (!claim.rowCount) {
      out.skipped++;
      continue;
    }
    const res = await send({ to: m.email, subject: msg.subject, text: msg.text }).catch(() => ({ sent: false }));
    if (res.sent) {
      await pool.query("UPDATE member_profiles SET visible_from = $3, updated_at = now() WHERE user_id = $1 AND notice_sent_at = $2", [m.user_id, now, visibleFrom]);
      out.sent++;
    } else {
      out.failed++;
      await pool.query("UPDATE member_profiles SET notice_sent_at = NULL WHERE user_id = $1 AND notice_sent_at = $2 AND visible_from IS NULL", [m.user_id, now]);
    }
  }
  return out;
}

