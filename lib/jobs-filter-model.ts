/**
 * The parts of the job filters the phone sheet needs in the browser. Nothing here reads the database, so a client component can
 * import it; the search code (lib/jobs-search.ts) imports it too, so the page and the sheet cannot disagree.
 */
import type { ExperienceLevel } from "./jobs/classify";

/** The pay bands the Search page offers for India, in LPA. `max` is exclusive; null means no upper limit. */
export const SALARY_BANDS = [
  { id: "none", label: "Not disclosed" },
  { id: "0-3", label: "Up to 3", min: 0, max: 3 },
  { id: "3-6", label: "3 to 6", min: 3, max: 6 },
  { id: "6-10", label: "6 to 10", min: 6, max: 10 },
  { id: "10-15", label: "10 to 15", min: 10, max: 15 },
  { id: "15+", label: "15 and above", min: 15, max: null },
] as const;

/**
 * Entry, Mid and Senior for a USA search, built from the levels the jobs are read as. A job whose text says nothing about its level is
 * in none of them, the same as with the India levels.
 */
export const LEVEL_GROUPS: {
  id: "entry" | "mid" | "senior";
  label: string;
  levels: ExperienceLevel[];
}[] = [
  { id: "entry", label: "Entry level", levels: ["fresher", "internship"] },
  { id: "mid", label: "Mid level", levels: ["1-3", "3-5"] },
  { id: "senior", label: "Senior", levels: ["5+"] },
];

/** How many of Entry, Mid and Senior have any of their levels chosen. */
export function levelGroupsOn(experience: readonly string[]): number {
  return LEVEL_GROUPS.filter((g) => g.levels.some((l) => experience.includes(l))).length;
}

/** The most a pay box accepts (US dollars a year), so a typo cannot ask the database for something absurd. */
export const MAX_PAY = 10_000_000;

/** The place and date groups every list shows, in the order the designs give. */
export const POSTED_CHOICES = [
  { id: "1", label: "Last 24 hours" },
  { id: "7", label: "Last 7 days" },
  { id: "", label: "Any time" },
] as const;

/** The big cities offered as quick choices for India. */
export const INDIA_CITIES = [
  "Pune",
  "Bengaluru",
  "Hyderabad",
  "Mumbai",
  "Delhi NCR",
  "Chennai",
] as const;

/** Everything the phone sheet lets someone change, as text the address bar can carry. Keywords and sort are kept as they are. */
export type FilterDraft = {
  q: string;
  sort: string;
  country: string;
  place: string;
  remote: boolean;
  posted: string;
  mode: string[];
  experience: string[];
  type: string[];
  salary: string[];
  payMin: string;
  payMax: string;
  by: string;
};

const list = (p: URLSearchParams, k: string) =>
  (p.get(k) ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

/** Reads an address's query into a draft. Nothing is checked here: the server drops anything odd when the search runs. */
export function draftFromParams(p: URLSearchParams): FilterDraft {
  return {
    q: p.get("q") ?? "",
    sort: p.get("sort") ?? "",
    country: (p.get("country") ?? "").toUpperCase(),
    place: p.get("place") ?? "",
    remote: p.get("remote") === "1",
    posted: p.get("posted") ?? "",
    mode: list(p, "mode"),
    experience: [...new Set(list(p, "experience").map((x) => x.toLowerCase()))],
    type: list(p, "type"),
    salary: list(p, "salary"),
    payMin: p.get("payMin") ?? "",
    payMax: p.get("payMax") ?? "",
    by: p.get("by") ?? "",
  };
}

/**
 * The draft as a query, in the same order and with the same names lib/jobs-search.ts filtersToQuery writes, so the address a
 * sheet sends is the address a link would have had. A figure or choice that does not belong to the chosen country is left out.
 */
export function draftToParams(d: FilterDraft): URLSearchParams {
  const p = new URLSearchParams();
  const usa = d.country === "US";
  if (d.q) p.set("q", d.q);
  if (d.place.trim()) p.set("place", d.place.trim());
  if (d.country) p.set("country", d.country);
  if (d.remote) p.set("remote", "1");
  if (d.experience.length) p.set("experience", d.experience.join(","));
  if (d.mode.length) p.set("mode", d.mode.join(","));
  if (d.type.length && usa) p.set("type", d.type.join(","));
  if (d.salary.length && d.country === "IN")
    p.set("salary", d.salary.join(","));
  const pay = (v: string) => {
    const n = Number.parseInt(v, 10);
    return Number.isFinite(n) && n > 0 ? String(Math.min(n, MAX_PAY)) : "";
  };
  let lo = usa ? pay(d.payMin) : "";
  let hi = usa ? pay(d.payMax) : "";
  if (lo && hi && Number(lo) > Number(hi)) [lo, hi] = [hi, lo];
  if (lo) p.set("payMin", lo);
  if (hi) p.set("payMax", hi);
  if (d.posted === "1" || d.posted === "7") p.set("posted", d.posted);
  if (d.by === "company" || d.by === "other") p.set("by", d.by);
  if (d.sort) p.set("sort", d.sort);
  return p;
}

/** How many choices are on in a draft, for the phone button and the sheet. Keywords and sort are not filters. */
export function draftCount(d: FilterDraft): number {
  const usa = d.country === "US";
  const modes = new Set([...d.mode, ...(d.remote ? ["remote"] : [])]);
  return (
    (d.posted ? 1 : 0) +
    (d.country ? 1 : 0) +
    (d.place.trim() ? 1 : 0) +
    (usa ? levelGroupsOn(d.experience) : d.experience.length) +
    modes.size +
    (usa ? d.type.length : 0) +
    (d.country === "IN" ? d.salary.length : 0) +
    (usa &&
    (Number.parseInt(d.payMin, 10) > 0 || Number.parseInt(d.payMax, 10) > 0)
      ? 1
      : 0) +
    (d.by ? 1 : 0)
  );
}
