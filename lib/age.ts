/**
 * Age rules for release 1. Dates are plain calendar dates (YYYY-MM-DD) and "today" is the date in India, which is
 * where members are; India has no daylight saving, so a fixed offset is exact. A birthday on 29 February counts
 * from 1 March in years without one.
 */

export const MIN_AGE = 16;
export const ADULT_AGE = 18;
const MAX_AGE = 110;

export type AgeBand = "under16" | "16to17" | "adult";

export function todayInIndia(now: Date = new Date()): string {
  return new Date(now.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
}

/** A real calendar date written exactly as YYYY-MM-DD, or null. */
export function parseIsoDate(s: unknown): { y: number; m: number; d: number } | null {
  if (typeof s !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return { y, m: mo, d };
}

/** Whole years between a birth date and a day. Both are YYYY-MM-DD and must be valid. */
export function ageOn(birth: string, day: string): number {
  const b = parseIsoDate(birth);
  const t = parseIsoDate(day);
  if (!b || !t) throw new Error("ageOn needs two valid dates");
  const before = t.m < b.m || (t.m === b.m && t.d < b.d);
  return t.y - b.y - (before ? 1 : 0);
}

export function ageBand(age: number): AgeBand {
  return age < MIN_AGE ? "under16" : age < ADULT_AGE ? "16to17" : "adult";
}

export type BirthDateCheck = { ok: true; birthDate: string; age: number; band: AgeBand } | { ok: false; error: string };

/** What a member typed, checked for a real date that is not in the future and not absurdly old. */
export function checkBirthDate(input: unknown, now: Date = new Date()): BirthDateCheck {
  if (!parseIsoDate(input)) return { ok: false, error: "Enter your date of birth as a real date." };
  const birthDate = input as string;
  const today = todayInIndia(now);
  if (birthDate > today) return { ok: false, error: "That date is in the future. Check it and try again." };
  const age = ageOn(birthDate, today);
  if (age > MAX_AGE) return { ok: false, error: "Check the year of your date of birth." };
  return { ok: true, birthDate, age, band: ageBand(age) };
}
