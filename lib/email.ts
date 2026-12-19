import { siteUrl } from "./site-url";
import { COMPANY } from "./company";
import { EMAIL_SIGN_OFF } from "./tagline";

/** Header names are plain tokens and values are one line: anything else could inject another header. */
function cleanHeaders(h: Record<string, string>): Record<string, string> | "invalid" | null {
  const entries = Object.entries(h);
  if (!entries.length) return null;
  for (const [k, v] of entries) {
    if (!/^[A-Za-z][A-Za-z0-9-]{0,63}$/.test(k) || typeof v !== "string" || !v.trim() || /[\r\n\u0000]/.test(v)) return "invalid";
  }
  return h;
}

/**
 * Base email sender via Resend. Returns whether it was actually sent -
 * false either means Resend isn't configured (no RESEND_API_KEY) or the
 * send genuinely failed. Callers decide what to do with that - some
 * treat "not sent" as fine to ignore (support notifications), others
 * need to tell the user explicitly (verification, password reset).
 */
export async function sendEmail(params: {
  to: string;
  subject: string;
  text: string;
  replyTo?: string;
  /** Extra mail headers, e.g. List-Unsubscribe. Names and values are checked: no line breaks, no empty values. */
  headers?: Record<string, string>;
}): Promise<{ sent: boolean; reason?: string; retryable?: boolean }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { sent: false, reason: "RESEND_API_KEY not configured", retryable: false };
  const headers = params.headers ? cleanHeaders(params.headers) : null;
  if (headers === "invalid") return { sent: false, reason: "Invalid email header", retryable: false };

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.RESEND_FROM_EMAIL || "onboarding@resend.dev",
        to: params.to,
        // Replies to Lettr's emails go to the support inbox unless a caller says otherwise.
        reply_to: params.replyTo ?? COMPANY.contactEmail ?? undefined,
        subject: params.subject,
        text: params.text,
        ...(headers ? { headers } : {}),
      }),
      // A hung call must not hold a whole batch (or a request) until the platform kills it.
      signal: AbortSignal.timeout(15_000),
    });
    // retryable: trying again later can help (Resend is down, slow or rate limiting). A 4xx such as a bad address or an
    // bad request will fail the same way every time. 401 and 403 are a setup mistake (a rotated key, a domain not yet verified)
    // that gets fixed, so they are retried and the email still goes out afterwards.
    if (!res.ok) return { sent: false, reason: `Resend returned ${res.status}`, retryable: res.status >= 500 || [429, 408, 401, 403].includes(res.status) };
    return { sent: true };
  } catch (err) {
    return { sent: false, reason: err instanceof Error ? err.message : "Unknown error", retryable: true };
  }
}

function getAppUrl(): string {
  // Same address the sitemap uses, so links work even without NEXTAUTH_URL.
  return siteUrl();
}

export async function sendVerificationEmail(email: string, token: string): Promise<{ sent: boolean; reason?: string }> {
  const link = `${getAppUrl()}/verify-email?token=${token}`;
  return sendEmail({
    to: email,
    subject: "Verify your Lettr email",
    text: `Welcome to Lettr! Verify your email to finish setting up your account:\n\n${link}\n\nThis link expires in 24 hours.\n\n${EMAIL_SIGN_OFF}`,
  });
}

export async function sendPasswordResetEmail(email: string, token: string): Promise<{ sent: boolean; reason?: string }> {
  const link = `${getAppUrl()}/reset-password?token=${token}`;
  return sendEmail({
    to: email,
    subject: "Reset your Lettr password",
    text: `Someone requested a password reset for this Lettr account. If that was you, set a new password here:\n\n${link}\n\nThis link expires in 1 hour. If you didn't request this, you can safely ignore this email.\n\n${EMAIL_SIGN_OFF}`,
  });
}

export async function sendReviewReplyEmail(email: string, reply: string): Promise<{ sent: boolean; reason?: string }> {
  return sendEmail({
    to: email,
    subject: "Thanks for your feedback on Lettr",
    text: `${reply}\n\n${EMAIL_SIGN_OFF}`,
  });
}

export async function sendProConfirmationEmail(params: {
  email: string;
  passName: string;
  proUntil: string;
}): Promise<{ sent: boolean; reason?: string }> {
  return sendEmail({
    to: params.email,
    subject: "You're on Lettr Premium",
    text:
      `Thanks for buying the Lettr Premium ${params.passName}. Every Premium feature is now unlocked.\n\n` +
      `Your Premium runs until ${params.proUntil}. It won't renew on its own, so you'll never be charged again unless you buy another pass.\n\n` +
      `Your invoice is on your dashboard: ${getAppUrl()}/dashboard\n\n${EMAIL_SIGN_OFF}`,
  });
}

export async function sendProEndingSoonEmail(params: { email: string; proUntil: string }): Promise<{ sent: boolean; reason?: string }> {
  return sendEmail({
    to: params.email,
    subject: "Your Lettr Premium ends soon",
    text:
      `Your Lettr Premium ends on ${params.proUntil}. After that your account moves to the free plan, and all your resumes stay saved.\n\n` +
      (process.env.RAZORPAY_SUBSCRIPTIONS?.trim().toLowerCase() === "on"
        ? `To keep Premium, pick a plan once it ends:\n${getAppUrl()}/pricing\n\n${EMAIL_SIGN_OFF}`
        : `To keep Premium, buy another pass before then and the new time is added after your current end date:\n${getAppUrl()}/pricing\n\n${EMAIL_SIGN_OFF}`),
  });
}

/* ---------- Auto-renewing Premium plans ---------- */

type RenewalDetails = { email: string; price: string; period: string; renewsOn: string };

export async function sendAutoRenewStartedEmail(p: RenewalDetails): Promise<{ sent: boolean; reason?: string }> {
  return sendEmail({
    to: p.email,
    subject: "You're on Lettr Premium",
    text:
      `Thanks for joining Lettr Premium. Every Premium feature is now unlocked.\n\n` +
      `Your plan renews automatically at ${p.price} ${p.period}. The next renewal is on ${p.renewsOn}, and we'll email you 3 days before each one.\n\n` +
      `Cancel any time from your dashboard and Premium keeps running until the end of the time you've paid for:\n${getAppUrl()}/dashboard\n\n${EMAIL_SIGN_OFF}`,
  });
}

export async function sendRenewalReceiptEmail(p: RenewalDetails): Promise<{ sent: boolean; reason?: string }> {
  return sendEmail({
    to: p.email,
    subject: "Your Lettr Premium renewed",
    text:
      `Your Lettr Premium renewed (${p.price}). The next renewal is on ${p.renewsOn}.\n\n` +
      `Your invoice is on your dashboard, where you can also cancel any time:\n${getAppUrl()}/dashboard\n\n${EMAIL_SIGN_OFF}`,
  });
}

/**
 * Sent after each failed attempt to charge a renewal. Says what failed and what happens next; Premium ends on its
 * end date, and Razorpay retries once a day for up to 3 days after it.
 */
export async function sendRenewalFailedEmail(p: {
  email: string;
  price: string;
  /** What the bank or Razorpay said went wrong, if they said. */
  reason?: string | null;
  /** Premium's end date as shown to the member, e.g. "17 Jan 2027". */
  premiumDate?: string | null;
  /** True when that date has not passed yet. */
  premiumStillRunning?: boolean;
}): Promise<{ sent: boolean; reason?: string; retryable?: boolean }> {
  const reason = (p.reason ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  const premiumLine = p.premiumDate
    ? p.premiumStillRunning
      ? `Your Premium runs until ${p.premiumDate}.\n\n`
      : `Your Premium ended on ${p.premiumDate}.\n\n`
    : "";
  return sendEmail({
    to: p.email,
    subject: "Your Lettr Premium payment didn't go through",
    text:
      `We couldn't take your Lettr Premium renewal of ${p.price}${reason ? `. The reason given: ${reason}` : ""}.\n\n` +
      premiumLine +
      `Razorpay tries again once a day, up to 3 days after the due date. If one of those tries works, Premium comes back on its own and there is nothing more to do. ` +
      `Razorpay also emails you a link to change your card, which is the quickest way to fix this.\n\n` +
      `If this was the last try, the plan stops charging. You can start Premium again whenever you like:\n${getAppUrl()}/pricing\n\n` +
      `To check or change your plan:\n${getAppUrl()}/dashboard\n\n${EMAIL_SIGN_OFF}`,
  });
}

/**
 * Sent once to a member whose renewing plan was bought at an old price. It says the plan will not renew, until when
 * Premium runs, and the prices to renew at. Nothing is charged for the new plan until they choose it.
 */
export async function sendOldPlanEndingEmail(p: {
  email: string;
  /** Premium's end date as shown to the member, or null when Premium has already ended. */
  premiumUntil: string | null;
  monthly: string;
  quarter: string;
  taxNote?: string | null;
}): Promise<{ sent: boolean; reason?: string; retryable?: boolean }> {
  return sendEmail({
    to: p.email,
    subject: "Your Lettr Premium plan will not renew",
    text:
      `Lettr Premium has new prices, so the plan you bought at the old price will not renew. You will not be charged again for it.\n\n` +
      (p.premiumUntil
        ? `Your Premium keeps running until ${p.premiumUntil}, then your account moves to the free plan. All your resumes stay saved.\n\n`
        : `Your account is on the free plan. All your resumes stay saved.\n\n`) +
      (p.premiumUntil
        ? `To keep Premium after that, you can pick a plan at the new price once your current time has run out, so after ${p.premiumUntil}. Nothing is charged until you do:\n`
        : `To keep Premium, pick a plan at the new price. Nothing is charged until you do:\n`) +
      `Monthly: ${p.monthly}\n3 months: ${p.quarter}\n` +
      (p.taxNote ? `${p.taxNote}\n` : "") +
      `\n${getAppUrl()}/pricing\n\n${EMAIL_SIGN_OFF}`,
  });
}

export async function sendRenewalReminderEmail(p: RenewalDetails): Promise<{ sent: boolean; reason?: string }> {
  return sendEmail({
    to: p.email,
    subject: "Your Lettr Premium renews in 3 days",
    text:
      `Just a heads-up: your Lettr Premium renews on ${p.renewsOn} at ${p.price}.\n\n` +
      `Nothing to do if you want to keep it. To stop it, cancel from your dashboard before then. Premium keeps running until the end of the time you've paid for:\n${getAppUrl()}/dashboard\n\n${EMAIL_SIGN_OFF}`,
  });
}

export async function sendAutoRenewCancelledEmail(params: { email: string; proUntil: string | null }): Promise<{ sent: boolean; reason?: string }> {
  return sendEmail({
    to: params.email,
    subject: "Your Lettr Premium won't renew",
    text:
      `You've cancelled your Premium plan, so you won't be charged again. ` +
      (params.proUntil
        ? `Premium keeps running until ${params.proUntil}, then your account moves to the free plan. `
        : `Your account is on the free plan. `) +
      `All your resumes stay saved.\n\n` +
      `You can come back any time from ${getAppUrl()}/pricing\n\n${EMAIL_SIGN_OFF}`,
  });
}


export type JobAlertEmailJob = { title: string; company: string; place: string | null; source: string; url: string };

const oneLine = (t: string) => t.replace(/\s+/g, " ").trim();

/**
 * The email for one job alert: up to ten new jobs, each with where it came from and a link to its page on Lettr,
 * and the unsubscribe link. The one-click headers let mail apps unsubscribe without opening anything.
 */
export async function sendJobAlertEmail(p: {
  email: string;
  summary: string;
  jobs: JobAlertEmailJob[];
  total: number;
  searchUrl: string;
  manageUrl: string;
  unsubscribeConfirmUrl: string;
  unsubscribePostUrl: string;
}): Promise<{ sent: boolean; reason?: string; retryable?: boolean }> {
  const lines = p.jobs.map(
    (j, i) =>
      `${i + 1}. ${oneLine(j.title)} at ${oneLine(j.company)}${j.place ? ` (${oneLine(j.place)})` : ""}\n   Source: ${oneLine(j.source)}\n   ${j.url}`
  );
  const more = p.total > p.jobs.length ? `\n${p.total - p.jobs.length} more new ${p.total - p.jobs.length === 1 ? "job" : "jobs"}: ${p.searchUrl}\n` : "";
  return sendEmail({
    to: p.email,
    subject: `${p.total} new ${p.total === 1 ? "job" : "jobs"}: ${oneLine(p.summary).slice(0, 80)}`,
    text:
      `New jobs for your Lettr alert (${oneLine(p.summary)}):\n\n${lines.join("\n\n")}\n${more}\n` +
      `Each job links to its page on Lettr, which links on to the source to apply.\n\n` +
      `Manage your alerts: ${p.manageUrl}\nUnsubscribe from this alert: ${p.unsubscribeConfirmUrl}\n\n${EMAIL_SIGN_OFF}`,
    headers: {
      "List-Unsubscribe": `<${p.unsubscribePostUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  });
}

export { getAppUrl };
