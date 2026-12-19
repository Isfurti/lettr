/**
 * Follow-up email for a job in the Applied column. Db-free so the browser can use it.
 * The AI writes a short draft; the member copies it or opens it in their own email app.
 * Nothing is ever sent for them.
 */

export const FOLLOW_UP_MAX_WORDS = 130;

/** "3 Dec" from a stored YYYY-MM-DD date; "" when missing or not a date. */
export function appliedDayLabel(date: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? "");
  if (!m) return "";
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

/** Plain text only: drops markdown marks, a stray subject line and extra blank lines, and caps the length. */
export function cleanFollowUp(text: string): string {
  const body = text
    .replace(/\r/g, "")
    .replace(/^\s*subject\s*:.*\n+/i, "")
    .replace(/[*_`#>]+/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return withGreeting(
    body.length > 1500 ? body.slice(0, 1500).trimEnd() : body,
  );
}

export const GREETING = "Hello [Hiring manager],";

/** The first line is always the placeholder greeting, so the AI cannot make up a recruiter's name. */
function withGreeting(body: string): string {
  const lines = body.split("\n");
  if (/^(hello|hi|dear)\b/i.test(lines[0].trim())) lines[0] = GREETING;
  else lines.unshift(GREETING, "");
  return lines.join("\n");
}

export function followUpSubject(role: string, company: string): string {
  const what = role.trim() ? `${role.trim()} application` : "my application";
  return company.trim() && role.trim()
    ? `Following up: ${what} at ${company.trim()}`
    : `Following up on ${what}`;
}

/** The link behind "Open in my email". No address: the member adds the recruiter's. */
export function followUpMailto(subject: string, body: string): string {
  // Some email apps refuse very long links, so the link carries at most about 1,900 characters; Copy always has the whole text.
  let text = body.replace(/\r?\n/g, "\r\n");
  const make = (t: string) =>
    `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(t)}`;
  while (make(text).length > 1900 && text.length > 20)
    text = text.slice(0, Math.floor(text.length * 0.9));
  return make(text);
}
