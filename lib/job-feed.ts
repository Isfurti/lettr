import { listNewest, type JobCard } from "./jobs-search";
import { sourceCredit } from "./jobs/sources";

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
};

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
): Promise<JobCard[]> {
  try {
    return await listNewest(
      {
        q: "",
        place: "",
        remote: segment.query.remote,
        country: segment.query.country,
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
};

/** A listed job turned into the plain values a feed row shows. */
export function toFeedJob(
  j: FeedSource,
  now: Date,
  matchedTerms?: string[],
): FeedJob {
  const place = [
    j.locationText,
    j.remote && !/remote/i.test(j.locationText ?? "") ? "Remote" : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const credit = sourceCredit(j.source);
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
