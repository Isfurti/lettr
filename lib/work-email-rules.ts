/** Rules for the optional work email on the Settings page. No database here: client code and tests can import it. */

/** Personal mailbox providers: a work email is one a company gave you. */
const PERSONAL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.in",
  "yahoo.co.in",
  "ymail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "pm.me",
  "rediffmail.com",
  "mail.com",
  "gmx.com",
  "gmx.net",
  "zoho.com",
  "yandex.com",
  "tutanota.com",
]);

/** One address, lower case, or null if it is not a plausible single work address. */
export function parseWorkEmail(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const e = input.trim().toLowerCase();
  if (e.length < 6 || e.length > 254) return null;
  if (/[\s,;<>()"'\\]/.test(e)) return null; // one address only: no lists, display names or comments
  const m = /^([a-z0-9._%+-]{1,64})@([a-z0-9-]+(?:\.[a-z0-9-]+)+)$/.exec(e);
  if (!m) return null;
  if (PERSONAL_DOMAINS.has(m[2])) return null;
  return e;
}

/** A name for the Account card: no control or direction-changing characters, 1 to 100 characters. */
export function cleanName(input: unknown): string | null {
  if (typeof input !== "string") return null;
  // eslint-disable-next-line no-control-regex
  const n = input
    .replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return n.length >= 1 && n.length <= 100 ? n : null;
}

/** A phone number as typed: digits, +, spaces, dashes and brackets, 7 to 20 characters. Empty means none. */
export function cleanPhone(input: unknown): string | null | undefined {
  if (input == null) return null;
  if (typeof input !== "string") return undefined;
  const p = input.trim();
  if (p === "") return null;
  return /^[+0-9()\-\s]{7,20}$/.test(p) && /\d{6,}/.test(p.replace(/\D/g, ""))
    ? p
    : undefined;
}
