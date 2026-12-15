import { createHash, randomBytes } from "node:crypto";
import { extractKeywords } from "../ats-score";
import type { DisplayPolicy, NormalizedJob, RawJob } from "./types";

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "-",
  hellip: "...", rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', bull: "-",
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : " ";
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

/**
 * Feeds send HTML, sometimes entity-escaped (Greenhouse does). This returns plain
 * text with paragraph and list breaks kept. Never returns markup.
 */
export function htmlToText(input: string | null | undefined): string {
  if (!input) return "";
  let s = decodeEntities(input);
  s = s
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|ul|ol|tr)>/gi, "\n\n")
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<[^>]*>/g, " ");
  s = decodeEntities(s);
  return s
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export const EXCERPT_CHARS = 600;
export const FULL_CHARS = 20000;

export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const at = cut.lastIndexOf(" ");
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).trimEnd()}...`;
}

/** http and https only, so an apply link can never be a javascript: or data: address. */
export function safeHttpUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  try {
    const url = new URL(u.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const COMPANY_SUFFIX = /\b(inc|llc|ltd|limited|pvt|private|corp|corporation|gmbh|plc|co)\b/g;

/** Same company, title and place from two sources give the same key; the earliest row is the one shown. */
export function dedupeKey(company: string, title: string, location: string | null): string {
  const c = norm(company).replace(COMPANY_SUFFIX, " ").replace(/\s+/g, " ").trim();
  return createHash("sha1").update(`${c}|${norm(title)}|${norm(location ?? "")}`).digest("hex").slice(0, 16);
}

function slugPart(s: string, max: number): string {
  return norm(s).replace(/\s+/g, "-").slice(0, max).replace(/-+$/, "");
}

/** title-company-shortid. Fixed when the job is first stored, so a link never changes. */
export function makeSlug(title: string, company: string): string {
  const id = randomBytes(5).toString("hex");
  return [slugPart(title, 60) || "job", slugPart(company, 40), id].filter(Boolean).join("-");
}

/** Patterns that mark paid-to-apply and similar scams. Conservative: each needs a clear phrase. */
const SCAM: [string, RegExp][] = [
  ["asks for a fee", /\b(registration|processing|training|security|application|refundable|joining)\s+(fee|fees|deposit)\b/i],
  ["asks for a fee", /\b(pay|send|deposit)\b[^.\n]{0,40}\bto\s+(start|get hired|secure (the|your) (job|position))\b/i],
  ["gift cards or money-transfer apps", /\b(buy gift\s*cards?|gift\s*cards? (for|to) (clients?|customers?)|western union|moneygram)\b/i],
  ["cheque or mystery-shopper scheme", /\b(mystery shopper|check cashing|cheque cashing|reship(ping)?)\b/i],
  ["too-good pay claim", /\bearn\s+(up to\s+)?[$₹£€]?\s?\d[\d,]*\s*(\/|per|a)\s*(day|hour|hr)\b[^.]{0,60}\b(from home|no experience|part[- ]time)/i],
  ["no experience and instant pay", /\bno experience (needed|required|necessary)\b[^.]{0,60}\b(earn|income|paid daily|daily pay)\b/i],
];

export function scamReason(title: string, description: string): string | null {
  const text = `${title}\n${description}`;
  for (const [reason, re] of SCAM) if (re.test(text)) return reason;
  return null;
}

function cleanInt(n: number | null | undefined): number | null {
  if (n == null || !Number.isFinite(n)) return null;
  const v = Math.round(n);
  return v > 0 && v < 2_000_000_000 ? v : null;
}

/**
 * Validates and cleans one feed entry. Returns null when it cannot be shown:
 * missing title, company or id, or an apply link that is not http(s).
 */
export function normalizeJob(raw: RawJob, policy: DisplayPolicy): NormalizedJob | null {
  const title = raw.title?.replace(/\s+/g, " ").trim().slice(0, 200);
  const companyName = raw.companyName?.replace(/\s+/g, " ").trim().slice(0, 150);
  const sourceJobId = String(raw.sourceJobId ?? "").trim().slice(0, 200);
  const applyUrl = safeHttpUrl(raw.applyUrl);
  if (!title || !companyName || !sourceJobId || !applyUrl) return null;

  const fullText = htmlToText(raw.description);
  const descriptionText = fullText
    ? policy === "excerpt"
      ? clip(fullText, EXCERPT_CHARS)
      : clip(fullText, FULL_CHARS)
    : null;
  const locationText = raw.locationText ? raw.locationText.replace(/\s+/g, " ").trim().slice(0, 200) || null : null;
  const cc = raw.countryCode?.trim().toUpperCase();
  const currency = raw.currency?.trim().toUpperCase();
  let min = cleanInt(raw.salaryMin);
  let max = cleanInt(raw.salaryMax);
  if (min != null && max != null && min > max) [min, max] = [max, min];

  const skillTokens = [
    ...new Set(extractKeywords(`${title}\n${fullText}`, 40).map((k) => k.toLowerCase().trim()).filter(Boolean)),
  ];

  return {
    sourceJobId,
    companyName,
    title,
    locationText,
    countryCode: cc && /^[A-Z]{2}$/.test(cc) ? cc : null,
    remote: !!raw.remote,
    salaryMin: min,
    salaryMax: max,
    currency: currency && /^[A-Z]{3}$/.test(currency) ? currency : null,
    descriptionText,
    display: policy,
    applyUrl,
    dedupeKey: dedupeKey(companyName, title, locationText),
    skillTokens,
    scamReason: scamReason(title, fullText),
  };
}
