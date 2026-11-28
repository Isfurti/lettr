import type { ExperienceEntry, ResumeData } from "./types";
import { MONTHS, currentMonthNumber, toMonthNumber } from "./resume-dates";

/**
 * Career breaks live in Experience as an ordinary entry whose title is "Career break" and whose
 * "company" line holds the reason (the same shape as the returning-to-work example). They print on
 * every template and export with no changes. They are not work, so months-worked ignores them;
 * they only explain a gap.
 */
export const BREAK_TITLE = "Career break";

const BREAK_RE = /^\s*(career break|employment gap|sabbatical|break from work)\b/i;

export function isCareerBreak(e: Pick<ExperienceEntry, "role">): boolean {
  return BREAK_RE.test(e.role ?? "");
}

export const BREAK_REASONS = [
  "Personal reasons",
  "Family care",
  "Further study",
  "Upskilling and courses",
  "Relocation",
  "Travel",
  "Starting a business",
] as const;

export function newBreak(reason: string, id: string): ExperienceEntry {
  return { id, role: BREAK_TITLE, company: reason, startDate: "", endDate: "", bullets: [""] };
}

export type Gap = { from: number; to: number; months: number };

/** Month number (as in resume-dates) → "Mar 2021". */
export function monthLabel(n: number): string {
  return `${MONTHS[((n % 12) + 12) % 12]} ${Math.floor(n / 12)}`;
}

/**
 * Stretches of at least `minMonths` with neither a job nor a career break. Null when any date can't
 * be read, so a messy resume gets no guess. Jobs and breaks are merged first, so overlapping jobs
 * and a break that covers a gap both close it. Time since the last entry counts too.
 */
export function findGaps(resume: ResumeData, now: Date, minMonths = 6): Gap[] | null {
  const ranges: Array<[number, number]> = [];
  const add = (start: string, end: string): boolean => {
    const s = toMonthNumber(start, "start", now);
    const e = toMonthNumber(end, "end", now);
    if (s === null || e === null || e < s) return false;
    ranges.push([s, e]);
    return true;
  };
  for (const exp of resume.experience) {
    if (!add(exp.startDate, exp.endDate)) return null;
    for (const r of exp.earlierRoles ?? []) if (!add(r.startDate, r.endDate)) return null;
  }
  if (ranges.length < 1) return [];
  ranges.sort((a, b) => a[0] - b[0]);
  const gaps: Gap[] = [];
  let curEnd = ranges[0][1];
  for (const [s, e] of ranges.slice(1)) {
    const months = s - curEnd - 1;
    if (months >= minMonths) gaps.push({ from: curEnd + 1, to: s - 1, months });
    curEnd = Math.max(curEnd, e);
  }
  // Nothing since the last entry: the gap recruiters notice most.
  const sinceLast = currentMonthNumber(now) - curEnd - 1;
  if (sinceLast >= minMonths) gaps.push({ from: curEnd + 1, to: currentMonthNumber(now) - 1, months: sinceLast });
  return gaps;
}
