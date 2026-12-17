import { randomBytes } from "node:crypto";
import pool, { ensureSchema, getUserById } from "./db";
import { hashToken } from "./token-hash";
import { normaliseEmail } from "./email-normalise";
import { isRateLimited, recordRateLimitHit } from "./rate-limit";
import { sendEmail, getAppUrl } from "./email";
import { EMAIL_SIGN_OFF } from "./tagline";
import { parseWorkEmail, cleanName, cleanPhone } from "./work-email-rules";

/** What the Settings page shows and changes: the account card, the two email switches, and the work email. */

export type MemberSettings = {
  name: string;
  email: string;
  emailVerified: boolean;
  phone: string;
  workEmail: string;
  workEmailVerified: boolean;
  jobAlertsOn: boolean;
  suggestedJobsOn: boolean;
};

export async function getMemberSettings(
  userId: string,
): Promise<MemberSettings | null> {
  await ensureSchema();
  const u = await getUserById(userId);
  if (!u) return null;
  const r = await pool.query(
    "SELECT phone, work_email, work_email_verified_at, alerts_off_at, suggested_off_at FROM users WHERE id = $1",
    [userId],
  );
  const x = r.rows[0] ?? {};
  return {
    name: u.name ?? "",
    email: u.email,
    emailVerified: Boolean(u.email_verified),
    phone: x.phone ?? "",
    workEmail: x.work_email ?? "",
    workEmailVerified: Boolean(x.work_email_verified_at),
    jobAlertsOn: !x.alerts_off_at,
    suggestedJobsOn: !x.suggested_off_at,
  };
}

export type SaveAccountResult = { ok: true } | { ok: false; error: string };

/** Name and phone. The work email is changed only through requestWorkEmail, so a typed address is never shown as verified. */
export async function saveAccount(
  userId: string,
  input: { name?: unknown; phone?: unknown },
): Promise<SaveAccountResult> {
  await ensureSchema();
  const name = cleanName(input.name);
  if (!name)
    return { ok: false, error: "Enter your name (up to 100 characters)." };
  const phone = cleanPhone(input.phone);
  if (phone === undefined)
    return {
      ok: false,
      error:
        "Enter a phone number with digits only (you can use + and spaces), or leave it empty.",
    };
  const r = await pool.query(
    "UPDATE users SET name = $2, phone = $3 WHERE id = $1",
    [userId, name, phone],
  );
  return r.rowCount ? { ok: true } : { ok: false, error: "Account not found." };
}

/**
 * Job alerts on or off. Turning them back on starts from that moment (alerts_on_since), so what came in meanwhile is not sent as one
 * big email, and each alert keeps its own last-sent time and its daily or weekly rhythm.
 */
export async function setJobAlertsOn(
  userId: string,
  on: boolean,
): Promise<void> {
  await ensureSchema();
  if (!on) {
    await pool.query(
      "UPDATE users SET alerts_off_at = COALESCE(alerts_off_at, now()) WHERE id = $1",
      [userId],
    );
    return;
  }
  await pool.query(
    "UPDATE users SET alerts_off_at = NULL, alerts_on_since = now() WHERE id = $1 AND alerts_off_at IS NOT NULL",
    [userId],
  );
}

export type WorkEmailRequest =
  | { status: "sent" }
  | { status: "invalid" }
  | { status: "needs_verified_email" }
  | { status: "rate_limited" };

/**
 * Starts verifying a work email: saves it as not yet verified and emails a link to it. The reply is the same, in content and in
 * the work done, whether or not another account already holds the address: a taken address gets a short "already in use" notice
 * instead of a link, and a failed send is never reported back, so nobody can use this to find out who is on Lettr. Limits that an
 * outsider could use up for someone else's address (the per-address cap) only skip the email quietly. The email holds nothing the
 * member typed except the address it goes to.
 */
export async function requestWorkEmail(
  userId: string,
  raw: unknown,
  now: Date = new Date(),
): Promise<WorkEmailRequest> {
  await ensureSchema();
  const email = parseWorkEmail(raw);
  if (!email) return { status: "invalid" };
  const u = await getUserById(userId);
  if (!u) return { status: "invalid" };
  if (!u.email_verified) return { status: "needs_verified_email" };
  const normalised = normaliseEmail(email);
  // Own limits: say so, they only ever concern the member's own tries. Checked together before any is counted.
  const userKey = userId;
  const pairKey = `work-email:${userId}:${normalised}`;
  if (
    (await isRateLimited(userKey, "work-email-send", 5, 24 * 60)) ||
    (await isRateLimited(pairKey, "work-email-pair", 3, 24 * 60))
  ) {
    return { status: "rate_limited" };
  }
  await recordRateLimitHit(userKey, "work-email-send");
  await recordRateLimitHit(pairKey, "work-email-pair");
  // The cap on one address across everybody: reaching it must not tell the owner anything, so it quietly sends nothing.
  const globalKey = `work-email-all:${normalised}`;
  const overGlobal = await isRateLimited(
    globalKey,
    "work-email-address",
    10,
    24 * 60,
  );
  if (!overGlobal) await recordRateLimitHit(globalKey, "work-email-address");
  const taken = await pool.query(
    "SELECT 1 FROM users WHERE work_email_normalised = $1 AND work_email_verified_at IS NOT NULL AND id <> $2",
    [normalised, userId],
  );
  const token = randomBytes(32).toString("base64url");
  const sendLink = !taken.rowCount && !overGlobal;
  // The address is saved either way; one that is taken or capped just never gets a working link.
  await pool.query(
    `UPDATE users SET work_email = $2, work_email_normalised = $3, work_email_verified_at = NULL,
            work_email_token_hash = $4, work_email_token_expiry = $5 WHERE id = $1`,
    [
      userId,
      email,
      normalised,
      sendLink ? hashToken(token) : null,
      sendLink ? new Date(now.getTime() + 24 * 3_600_000) : null,
    ],
  );
  if (!overGlobal) {
    const text = sendLink
      ? `Someone asked to add this address to a Lettr account as a work email. If that was you, open this link and press Confirm:\n\n${getAppUrl()}/settings/work-email?token=${token}\n\nThis link expires in 24 hours. If it wasn't you, ignore this email: nothing is verified until the button is pressed while signed in.\n\n${EMAIL_SIGN_OFF}`
      : `Someone asked to add this address to a Lettr account as a work email, but it is already verified on another Lettr account, so nothing was added. If that was you, sign in to that account to manage it. If it wasn't you, ignore this email.\n\n${EMAIL_SIGN_OFF}`;
    // A failed send is not reported: the member gets the same answer either way, and can ask again.
    await sendEmail({
      to: email,
      subject: sendLink
        ? "Confirm your work email on Lettr"
        : "Work email already in use on Lettr",
      text,
    }).catch(() => undefined);
  }
  return { status: "sent" };
}

/** Confirms the work email. Only the member the link was made for can use it, and only once; a GET never reaches this. */
export async function confirmWorkEmail(
  userId: string,
  token: unknown,
  now: Date = new Date(),
): Promise<boolean> {
  await ensureSchema();
  if (typeof token !== "string" || token.length < 20 || token.length > 200)
    return false;
  try {
    const r = await pool.query(
      `UPDATE users SET work_email_verified_at = $3, work_email_token_hash = NULL, work_email_token_expiry = NULL
        WHERE id = $1 AND work_email_token_hash = $2 AND work_email_token_expiry > $3 AND work_email_normalised IS NOT NULL
        RETURNING id`,
      [userId, hashToken(token), now],
    );
    return Boolean(r.rowCount);
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return false; // someone else verified this address first
    throw e;
  }
}

export async function removeWorkEmail(userId: string): Promise<void> {
  await ensureSchema();
  await pool.query(
    `UPDATE users SET work_email = NULL, work_email_normalised = NULL, work_email_verified_at = NULL,
            work_email_token_hash = NULL, work_email_token_expiry = NULL WHERE id = $1`,
    [userId],
  );
}
