import { createHash, randomBytes } from "node:crypto";
import { extractKeywords } from "../ats-score";
import { experienceLevelOf, jobTypeOf, workModeOf } from "./classify";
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
 * Text that Postgres will accept as JSON: no NUL or other control characters (new lines and tabs stay),
 * and no half of an emoji left by a cut.
 */
export function cleanText(s: string): string {
  return s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "");
}

/** Cuts by whole characters (an emoji is one), never in the middle of one. */
function cutChars(s: string, max: number): string {
  const chars = Array.from(s);
  return chars.length <= max ? s : chars.slice(0, max).join("");
}

/**
 * Feeds send HTML, sometimes entity-escaped (Greenhouse does). This returns plain
 * text with paragraph and list breaks kept. Never returns markup.
 */
export function htmlToText(input: string | null | undefined): string {
  if (!input) return "";
  let s = input;
  // A feed that escapes its HTML (&lt;p&gt;) has no real tags: undo that one level of escaping, then
  // read the HTML inside it like any other (its own entities are decoded once, at the end).
  if (!/<[a-z!/]/i.test(s) && /&lt;\/?[a-z]/i.test(s)) s = s.replace(/&(lt|gt|amp);/gi, (_m, e: string) => ({ lt: "<", gt: ">", amp: "&" })[e.toLowerCase()]!);
  s = s
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|ul|ol|tr)\s*>/gi, "\n\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    // Only tag-shaped text is removed, so "salary < 100k and > 50k" survives.
    .replace(/<\/?[a-z][^>]*>/gi, " ");
  s = decodeEntities(s);
  return cleanText(s)
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export const EXCERPT_CHARS = 600;
export const FULL_CHARS = 20000;

export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = cutChars(text, max);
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
  ["cheque or mystery-shopper scheme", /\b(mystery shopper|reship(ping)?)\b/i],
  ["too-good pay claim", /\bearn\s+(up to\s+)?[$₹£€]?\s?\d[\d,]*\s*(\/|per|a)\s*(day|hour|hr)\b[^.]{0,60}\b(from home|no experience|part[- ]time)/i],
  ["no experience and instant pay", /\bno experience (needed|required|necessary)\b[^.]{0,60}\b(earn|income|paid daily|daily pay)\b/i],
];

// "We never ask for a processing fee" is a warning, not a scam: drop negated fee phrases first.
const NEGATED_FEE = /\b(never|no|not|without|n't|nor)\b[^.\n]{0,60}\b(fees?|deposits?)\b/gi;

export function scamReason(title: string, description: string): string | null {
  const text = `${title}\n${description}`.replace(NEGATED_FEE, " ");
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
  const line = (s: string | null | undefined, max: number) => cutChars(cleanText(s ?? "").replace(/\s+/g, " ").trim(), max);
  const title = line(raw.title, 200);
  const companyName = line(raw.companyName, 150);
  const sourceJobId = line(String(raw.sourceJobId ?? ""), 200);
  const applyUrl = safeHttpUrl(raw.applyUrl);
  if (!title || !companyName || !sourceJobId || !applyUrl) return null;

  const fullText = htmlToText(raw.description);
  const descriptionText = fullText
    ? policy === "excerpt"
      ? clip(fullText, EXCERPT_CHARS)
      : clip(fullText, FULL_CHARS)
    : null;
  const locationText = line(raw.locationText, 200) || null;
  const cc = raw.countryCode?.trim().toUpperCase();
  const currency = raw.currency?.trim().toUpperCase();
  let min = cleanInt(raw.salaryMin);
  let max = cleanInt(raw.salaryMax);
  if (min != null && max != null && min > max) [min, max] = [max, min];

  const skillTokens = [
    ...new Set(extractKeywords(`${title}\n${fullText}`, 40).map((k) => k.toLowerCase().trim()).filter(Boolean)),
  ];

  const scam = scamReason(title, fullText);
  const dedupe = dedupeKey(companyName, title, locationText);
  const countryCode = cc && /^[A-Z]{2}$/.test(cc) ? cc : null;
  const currencyCode = currency && /^[A-Z]{3}$/.test(currency) ? currency : null;
  // Two parts: what the listing says, and what was read from the description. A run that had no
  // description (SmartRecruiters details are fetched a few at a time) compares the first part only.
  const sha = (v: unknown) => createHash("sha1").update(JSON.stringify(v)).digest("hex").slice(0, 20);
  const metaHash = sha([companyName, title, locationText, countryCode, !!raw.remote, min, max, currencyCode, policy, applyUrl, dedupe]);
  const workMode = workModeOf({ title, locationText, remote: !!raw.remote, description: fullText || null });
  const experienceLevel = experienceLevelOf({ title, description: fullText || null });
  const jobType = jobTypeOf({ title, description: fullText || null });
  const descHash = descriptionText === null ? "-" : sha([descriptionText, skillTokens, scam !== null, workMode, experienceLevel, jobType]);
  const contentHash = `${metaHash}.${descHash}`;

  return {
    sourceJobId,
    companyName,
    title,
    locationText,
    countryCode,
    remote: !!raw.remote,
    salaryMin: min,
    salaryMax: max,
    currency: currencyCode,
    descriptionText,
    display: policy,
    applyUrl,
    dedupeKey: dedupe,
    skillTokens,
    workMode,
    experienceLevel,
    jobType,
    contentHash,
    scamReason: scam,
  };
}
