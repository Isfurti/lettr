import { listNewest, type JobCard } from "./jobs-search";
import { sourceCredit, sourceLine } from "./jobs/sources";
import { WORK_MODE_LABEL, type WorkMode } from "./jobs/classify";

/** One job as the feeds show it. Plain values only, so a server page can hand it to a client component. */
export type FeedJob = {
  slug: string;
  title: string;
  companyName: string;
  place: string;
  sourceLabel: string;
  /** Where "via {source}" links to: the source's own page when Lettr knows it, else the job's apply address. */
  sourceHref: string;
  applyUrl: string;
  posted: string;
  matchedTerms?: string[];
  /** "Company site" or "via Remote OK". */
  sourceText: string;
  /** "Remote", "Hybrid" or "On-site" when the job text said so; empty when it did not. */
  mode: string;
  /** "₹12–18 LPA", "$120k–$150k": empty when the feed gave no usable figure. */
  salary: string;
  /** "2h ago", "3d ago": counted from when Lettr first saw the job. */
  postedShort: string;
  /** "4 of 5 skills": only for a member whose resume has skills, and only when the job lists enough. */
  skillMatch?: { have: number; of: number };
  /** "Apply" for a job read from the company's own board, "View" when the link goes to a job site's page. */
  applyLabel: "Apply" | "View";
};

const CURRENCY_SYMBOL: Record<string, string> = { USD: "$", EUR: "€", GBP: "£", INR: "₹", CAD: "CA$", AUD: "A$", SGD: "S$" };

/**
 * A yearly pay range as one short phrase. Feeds mix yearly, monthly and hourly figures without saying which, so an
 * amount that cannot be a yearly figure is left out: a wrong salary is worse than none.
 */
export function formatSalary(min: number | null, max: number | null, currency: string | null): string {
  if ((min == null && max == null) || !currency) return "";
  const lo = min ?? max!;
  const hi = max ?? min!;
  // Monthly and hourly pay is often sent as if it were yearly: below these figures it cannot be told apart.
  if (lo < (currency === "INR" ? 200_000 : 20_000)) return "";
  const open = min == null ? "Up to " : max == null ? "" : null;
  const plus = max == null ? "+" : "";
  if (currency === "INR") {
    const lakh = (n: number) => Math.round((n / 100_000) * 10) / 10;
    if (open !== null) return `${open}₹${lakh(lo)} LPA${plus}`;
    return lakh(lo) === lakh(hi) ? `₹${lakh(lo)} LPA` : `₹${lakh(lo)}–${lakh(hi)} LPA`;
  }
  const sym = CURRENCY_SYMBOL[currency] ?? `${currency} `;
  const k = (n: number) => Math.round(n / 1000);
  if (open !== null) return `${open}${sym}${k(lo)}k${plus}`;
  return k(lo) === k(hi) ? `${sym}${k(lo)}k` : `${sym}${k(lo)}k–${k(hi)}k`;
}

/** "just now", "5h ago", "3d ago", "30+ d ago". */
export function postedShort(d: Date | string, now: Date = new Date()): string {
  const ms = now.getTime() - new Date(d).getTime();
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 1) return "just now";
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days < 30 ? `${days}d ago` : "30+ d ago";
}

/** How many of a job's top skills the member's resume already lists. Null when there is nothing honest to say. */
export function skillMatch(jobSkills: string[], resumeSkills: string[]): { have: number; of: number } | null {
  const top = jobSkills.slice(0, 5);
  if (top.length < 3 || resumeSkills.length === 0) return null;
  const mine = new Set(resumeSkills.map((s) => s.toLowerCase()));
  return { have: top.filter((t) => mine.has(t.toLowerCase())).length, of: top.length };
}


/** "Posted today", "Posted 3 days ago": counted from the day Lettr first saw the job, which is what the feed can honestly say. */
export function postedAgo(d: Date | string, now: Date = new Date()): string {
  const days = Math.floor((now.getTime() - new Date(d).getTime()) / 86_400_000);
  if (days <= 0) return "Posted today";
  if (days === 1) return "Posted 1 day ago";
  return days < 30 ? `Posted ${days} days ago` : "Posted 30+ days ago";
}

export function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** "in India", "in the United States": the few country names that take "the". */
export function inCountry(name: string): string {
  return /^(United States|United Kingdom|United Arab Emirates|Netherlands|Philippines)$/.test(
    name,
  )
    ? `in the ${name}`
    : `in ${name}`;
}

/** The tabs over a feed of new jobs: one country, remote jobs, or everywhere. */
export type FeedSegment = {
  id: string;
  label: string;
  query: { country: string; remote: boolean };
};

export const REMOTE_SEGMENT: FeedSegment = {
  id: "remote",
  label: "Remote",
  query: { country: "", remote: true },
};
export const ALL_SEGMENT: FeedSegment = {
  id: "all",
  label: "All countries",
  query: { country: "", remote: false },
};

export function countrySegment(code: string): FeedSegment {
  return {
    id: code,
    label: countryName(code),
    query: { country: code, remote: false },
  };
}

/** The member's own country first, then Remote, one more country, then everywhere. No repeats. */
export function memberSegments(country: string | null): FeedSegment[] {
  const own = country && /^[A-Z]{2}$/.test(country) ? country : "IN";
  const other = own === "US" ? "IN" : "US";
  return [
    countrySegment(own),
    REMOTE_SEGMENT,
    countrySegment(other),
    ALL_SEGMENT,
  ];
}

/** The newest listed jobs of one segment, `limit` rows. A database problem is logged and gives an empty list, never an error page. */
export async function newJobs(
  segment: FeedSegment,
  limit: number,
  now: Date = new Date(),
  opts: { excludeFor?: string; experience?: string[] } = {},
): Promise<JobCard[]> {
  try {
    return await listNewest(
      {
        q: "",
        place: "",
        remote: segment.query.remote,
        country: segment.query.country,
        ...opts,
      },
      limit,
      now,
    );
  } catch (e) {
    console.error("job feed: could not load new jobs", e);
    return [];
  }
}

/** Where "See all jobs" goes for a segment. */
export function segmentHref(segment: FeedSegment): string {
  const p = new URLSearchParams();
  if (segment.query.country) p.set("country", segment.query.country);
  if (segment.query.remote) p.set("remote", "1");
  const s = p.toString();
  return s ? `/jobs?${s}` : "/jobs";
}

type FeedSource = {
  slug: string;
  title: string;
  companyName: string;
  locationText: string | null;
  remote?: boolean;
  source: string;
  applyUrl: string;
  firstSeenAt: Date | string;
  salaryMin?: number | null;
  salaryMax?: number | null;
  currency?: string | null;
  workMode?: string | null;
  skillTokens?: string[];
};

/** A listed job turned into the plain values a feed row shows. */
export function toFeedJob(
  j: FeedSource,
  now: Date,
  matchedTerms?: string[],
  resumeSkills?: string[],
): FeedJob {
  const place = [
    j.locationText,
    j.remote && !/remote/i.test(j.locationText ?? "") ? "Remote" : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const credit = sourceCredit(j.source);
  const line = sourceLine(j.source);
  const match = j.skillTokens && resumeSkills ? skillMatch(j.skillTokens, resumeSkills) : null;
  return {
    slug: j.slug,
    title: j.title,
    companyName: j.companyName,
    place,
    sourceLabel: credit.label,
    sourceHref: credit.url ?? j.applyUrl,
    applyUrl: j.applyUrl,
    posted: postedAgo(j.firstSeenAt, now),
    matchedTerms,
    sourceText: line.text,
    mode: j.workMode && j.workMode in WORK_MODE_LABEL ? WORK_MODE_LABEL[j.workMode as WorkMode] : j.remote ? "Remote" : "",
    salary: formatSalary(j.salaryMin ?? null, j.salaryMax ?? null, j.currency ?? null),
    postedShort: postedShort(j.firstSeenAt, now),
    skillMatch: match ?? undefined,
    applyLabel: line.companySite ? "Apply" : "View",
  };
}

export type PublicFeedData = {
  id: string;
  label: string;
  href: string;
  jobs: FeedJob[];
};

/** The lists under the tabs on the public home page: India, Remote and the United States, six jobs each. Empty tabs are dropped. */
export async function publicFeed(
  now: Date = new Date(),
): Promise<PublicFeedData[]> {
  const segments = [countrySegment("IN"), REMOTE_SEGMENT, countrySegment("US")];
  const lists = await Promise.all(segments.map((s) => newJobs(s, 6, now)));
  return segments
    .map((s, i) => ({
      id: s.id,
      label: s.label,
      href: segmentHref(s),
      jobs: lists[i].map((j) => toFeedJob(j, now)),
    }))
    .filter((s) => s.jobs.length > 0);
}

/** The tabs of the member Home feed, in the order the design shows them. */
export const HOME_TABS = [
  { id: "for-you", label: "For you" },
  { id: "latest", label: "Latest" },
  { id: "remote", label: "Remote" },
  { id: "fresher", label: "Fresher" },
] as const;
export type HomeTab = (typeof HOME_TABS)[number]["id"];

export function parseHomeTab(v: string | undefined): HomeTab {
  return HOME_TABS.find((t) => t.id === v)?.id ?? "for-you";
}

/**
 * The countries the Home toggle offers: India and the USA, plus the member's own country when it is neither.
 * The member's own country comes first and is the default.
 */
export function homeCountries(own: string | null): string[] {
  const mine = own && /^[A-Z]{2}$/.test(own) ? own : "IN";
  return [...new Set([mine, "IN", "US"])];
}

export function parseHomeCountry(v: string | undefined, own: string | null): string {
  const list = homeCountries(own);
  return v && list.includes(v.toUpperCase()) ? v.toUpperCase() : list[0];
}

/** Where "See all jobs" goes from a Home tab. */
export function homeSeeAllHref(tab: HomeTab, country: string): string {
  const p = new URLSearchParams();
  if (tab === "remote") p.set("remote", "1");
  else p.set("country", country);
  if (tab === "fresher") p.set("experience", "fresher");
  const s = p.toString();
  return s ? `/jobs?${s}` : "/jobs";
}

/** The jobs under a Home tab other than For you. Latest and Fresher follow the country toggle; Remote is worldwide. */
export async function homeFeed(
  tab: Exclude<HomeTab, "for-you">,
  country: string,
  userId: string,
  limit: number,
  now: Date = new Date(),
): Promise<JobCard[]> {
  const segment = tab === "remote" ? REMOTE_SEGMENT : countrySegment(country);
  return newJobs(segment, limit, now, {
    excludeFor: userId,
    experience: tab === "fresher" ? ["fresher"] : undefined,
  });
}
