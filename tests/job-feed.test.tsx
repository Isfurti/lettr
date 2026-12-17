import { describe, it, expect, afterAll, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import pool from "@/lib/db";
import {
  memberSegments,
  newJobs,
  postedAgo,
  publicFeed,
  segmentHref,
  countrySegment,
  inCountry,
  REMOTE_SEGMENT,
  toFeedJob,
  type FeedJob,
} from "@/lib/job-feed";
import { FeedRows } from "@/components/home/FeedRows";
import { PublicJobFeed } from "@/components/home/PublicJobFeed";

let status: "authenticated" | "unauthenticated" = "unauthenticated";
vi.mock("next-auth/react", () => ({ useSession: () => ({ status }) }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

const jobs: string[] = [];
async function job(over: {
  title: string;
  country?: string | null;
  remote?: boolean;
  seen?: string;
}) {
  const id = randomUUID();
  jobs.push(id);
  await pool.query(
    `INSERT INTO jobs (id, source, source_job_id, company_name, title, apply_url, slug, location_text, country_code, remote, description_text, status, first_seen_at, last_seen_at, expires_at)
     VALUES ($1,'greenhouse:feedtest',$1,'Feed Co',$2,'https://boards.example.com/feed/1',$3,'Pune',$4,$5,'x','active',$6,$6, now() + interval '30 days')`,
    [
      id,
      over.title,
      `feed-${id.replace(/-/g, "").slice(0, 12)}`,
      over.country === undefined ? "IN" : over.country,
      over.remote ?? false,
      over.seen ?? new Date().toISOString(),
    ],
  );
  return id;
}
afterAll(async () => {
  await pool.query("DELETE FROM jobs WHERE id = ANY($1)", [jobs]);
});

const NOW = new Date("2026-12-17T10:00:00Z");

describe("postedAgo", () => {
  it("counts days from when Lettr first saw the job", () => {
    expect(postedAgo(new Date("2026-12-17T01:00:00Z"), NOW)).toBe(
      "Posted today",
    );
    expect(postedAgo(new Date("2026-12-16T09:00:00Z"), NOW)).toBe(
      "Posted 1 day ago",
    );
    expect(postedAgo(new Date("2026-12-12T09:00:00Z"), NOW)).toBe(
      "Posted 5 days ago",
    );
    expect(postedAgo(new Date("2026-10-01T09:00:00Z"), NOW)).toBe(
      "Posted 30+ days ago",
    );
  });
});

describe("segments", () => {
  it("starts with the member's own country, then Remote, one other country and everywhere, with no repeats", () => {
    expect(memberSegments("IN").map((s) => s.id)).toEqual([
      "IN",
      "remote",
      "US",
      "all",
    ]);
    expect(memberSegments("US").map((s) => s.id)).toEqual([
      "US",
      "remote",
      "IN",
      "all",
    ]);
    expect(memberSegments("GB").map((s) => s.id)).toEqual([
      "GB",
      "remote",
      "US",
      "all",
    ]);
    expect(memberSegments(null)[0].id).toBe("IN");
    expect(memberSegments("not a code")[0].id).toBe("IN");
  });
  it("links See all jobs to the same filter", () => {
    expect(segmentHref(countrySegment("IN"))).toBe("/jobs?country=IN");
    expect(segmentHref(REMOTE_SEGMENT)).toBe("/jobs?remote=1");
    expect(segmentHref(memberSegments("IN")[3])).toBe("/jobs");
  });
});

describe("new jobs and the public feed", () => {
  // These jobs are dated far ahead so they are always the newest, however many other jobs the test database holds.
  it("lists the newest jobs of a country, newest first, crediting the source", async () => {
    await job({ title: "Feed Old Role", seen: "2031-01-01T00:00:00Z" });
    await job({ title: "Feed Fresh Role", seen: "2031-01-02T00:00:00Z" });
    const list = await newJobs(countrySegment("IN"), 20, NOW);
    const titles = list.map((j) => j.title);
    expect(titles.indexOf("Feed Fresh Role")).toBeGreaterThanOrEqual(0);
    expect(titles.indexOf("Feed Fresh Role")).toBeLessThan(
      titles.indexOf("Feed Old Role"),
    );
    const row = toFeedJob(
      list.find((j) => j.title === "Feed Fresh Role")!,
      NOW,
    );
    expect(row).toMatchObject({
      companyName: "Feed Co",
      place: "Pune",
      applyUrl: "https://boards.example.com/feed/1",
      posted: "Posted today",
    });
    expect(row.sourceLabel.length).toBeGreaterThan(0);
    expect(row.sourceHref).toMatch(/^https?:\/\//);
  });
  it("shows Remote on a remote job and keeps other countries out of a country tab", async () => {
    await job({
      title: "Feed Remote Role",
      country: "US",
      remote: true,
      seen: "2031-01-05T00:00:00Z",
    });
    const inIndia = await newJobs(countrySegment("IN"), 20, NOW);
    expect(inIndia.map((j) => j.title)).not.toContain("Feed Remote Role");
    const remote = await newJobs(REMOTE_SEGMENT, 20, NOW);
    const hit = remote.find((j) => j.title === "Feed Remote Role")!;
    expect(toFeedJob(hit, NOW).place).toBe("Pune · Remote");
  });
  it("gives six jobs per tab at most and drops empty tabs", async () => {
    await job({ title: "Feed Tab Role", seen: "2031-01-06T00:00:00Z" });
    const feed = await publicFeed(NOW);
    for (const tab of feed) {
      expect(tab.jobs.length).toBeGreaterThan(0);
      expect(tab.jobs.length).toBeLessThanOrEqual(6);
    }
    expect(feed.map((t) => t.id)).toEqual(expect.arrayContaining(["IN"]));
  });
  it("gives an empty list, and logs, when the database fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const bad = {
      id: "x",
      label: "x",
      query: { country: "IN", remote: false },
    };
    const orig = pool.query.bind(pool);
    (pool as unknown as { query: unknown }).query = () => Promise.reject(new Error("db down"));
    try {
      expect(await newJobs(bad, 6, NOW)).toEqual([]);
      expect(spy).toHaveBeenCalled();
    } finally {
      pool.query = orig;
      spy.mockRestore();
    }
  });
  it("words the country in a heading", () => {
    expect(inCountry("India")).toBe("in India");
    expect(inCountry("United States")).toBe("in the United States");
  });
});

const sample: FeedJob[] = [1, 2, 3, 4, 5].map((n) => ({
  slug: `job-${n}`,
  title: `Role ${n}`,
  companyName: "Acme",
  place: "Pune",
  sourceLabel: "Greenhouse",
  sourceHref: "https://www.greenhouse.com",
  applyUrl: `https://boards.example.com/${n}`,
  posted: "Posted today",
  matchedTerms: n === 1 ? ["SQL", "Power BI"] : undefined,
}));

describe("FeedRows", () => {
  it("Suggested rows show the matched terms, Dismiss, and Apply on the source", () => {
    const html = renderToStaticMarkup(
      <FeedRows jobs={sample} kind="suggested" />,
    );
    expect(html).toContain("Matches your resume:");
    expect(html).toContain(">SQL<");
    expect(html).toContain("Dismiss Role 1");
    expect(html).toContain('href="https://boards.example.com/1"');
    expect(html).toContain("Apply on Greenhouse");
    expect(html).toContain('rel="nofollow noopener noreferrer"');
    expect(html).toMatch(
      /Posted today · via\s*<a href="https:\/\/www\.greenhouse\.com"[^>]*rel="nofollow noopener noreferrer"[^>]*>Greenhouse<\/a>/,
    );
  });
  it("New job rows have no Dismiss and no match line", () => {
    const plain = sample.map(
      ({ matchedTerms, ...rest }) => (void matchedTerms, rest),
    );
    const html = renderToStaticMarkup(<FeedRows jobs={plain} kind="new" />);
    expect(html).not.toContain("Dismiss");
    expect(html).not.toContain("Matches your resume");
  });
  it("shows only the first rows on a phone and the rest from the tablet width up", () => {
    const html = renderToStaticMarkup(
      <FeedRows jobs={sample} kind="new" phoneRows={3} />,
    );
    expect(html.match(/hidden md:flex/g)).toHaveLength(2);
  });
  it("uses a letter tile, never a logo image", () => {
    const html = renderToStaticMarkup(<FeedRows jobs={sample} kind="new" />);
    expect(html).not.toContain("<img");
    expect(html).toContain(">A<");
  });
});

describe("PublicJobFeed", () => {
  const segments = [
    {
      id: "IN",
      label: "India",
      href: "/jobs?country=IN",
      jobs: sample.slice(0, 2),
    },
    {
      id: "remote",
      label: "Remote",
      href: "/jobs?remote=1",
      jobs: sample.slice(2, 4),
    },
  ];
  it("renders the first tab's jobs with real links, and a Save that signs a visitor up and returns to the same job", () => {
    status = "unauthenticated";
    const html = renderToStaticMarkup(<PublicJobFeed segments={segments} />);
    expect(html).toContain('href="/jobs/job-1"');
    expect(html).toContain("Role 1");
    expect(html).toContain(
      `href="/signup?continue=${encodeURIComponent("job:job-1:save")}"`,
    );
    expect(html).toContain("See all India jobs");
  });
  it("renders every tab's jobs for search engines, with only the first panel visible", () => {
    status = "unauthenticated";
    const html = renderToStaticMarkup(<PublicJobFeed segments={segments} />);
    expect(html).toContain("Role 3");
    expect(html.match(/role="tabpanel"/g)).toHaveLength(2);
    expect(html).toMatch(/id="feed-panel-remote"[^>]*hidden/);
    expect(html).not.toMatch(/id="feed-panel-IN"[^>]*hidden/);
    expect(html).toMatch(/id="feed-tab-IN"[^>]*aria-controls="feed-panel-IN"/);
    expect(html).toMatch(/id="feed-tab-remote"[^>]*tabindex="-1"/);
  });
  it("credits each job to its source with a link", () => {
    const html = renderToStaticMarkup(<PublicJobFeed segments={segments} />);
    expect(html).toContain('href="https://www.greenhouse.com"');
  });
  it("sends a signed-in member to the job page, which asks before saving", () => {
    status = "authenticated";
    const html = renderToStaticMarkup(<PublicJobFeed segments={segments} />);
    expect(html).toContain('href="/jobs/job-1?action=save"');
  });
  it("renders nothing without segments", () => {
    expect(renderToStaticMarkup(<PublicJobFeed segments={[]} />)).toBe("");
  });
});
