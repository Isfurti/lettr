import { describe, it, expect, afterAll, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import pool from "@/lib/db";
import {
  formatSalary,
  homeCountries,
  homeFeed,
  homeSeeAllHref,
  parseHomeCountry,
  parseHomeTab,
  postedShort,
  skillMatch,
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
import { hideJob } from "@/lib/matching";
import { sourceLine } from "@/lib/jobs/sources";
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
  sourceText: "via Greenhouse",
  mode: "",
  salary: "",
  postedShort: "2h ago",
  applyLabel: "Apply" as const,
}));

describe("FeedRows", () => {
  it("shows the design row: matched terms, Hide, Apply, Tailor my resume, hours ago and the credited source", () => {
    const html = renderToStaticMarkup(
      <FeedRows jobs={sample} kind="suggested" />,
    );
    expect(html).toContain("Matches your resume:");
    expect(html).toContain(">SQL<");
    expect(html).toContain("Hide Role 1");
    expect(html).not.toContain("Dismiss");
    expect(html).toContain('href="https://boards.example.com/1"');
    expect(html).toContain('aria-label="Apply Role 1 on Greenhouse"');
    expect(html).toContain('rel="nofollow noopener noreferrer"');
    expect(html).toContain('href="/jobs/job-1/tailor"');
    expect(html).toContain("Tailor my resume");
    expect(html).toMatch(
      /2h ago<\/span><span aria-hidden="true">·<\/span><span>via\s*<a href="https:\/\/www\.greenhouse\.com"[^>]*rel="nofollow noopener noreferrer"[^>]*>Greenhouse<\/a>/,
    );
  });
  it("writes Company · place · mode · salary on one line, leaving out what is missing and not repeating Remote", () => {
    const row = (over: Partial<FeedJob>) =>
      renderToStaticMarkup(<FeedRows jobs={[{ ...sample[0], ...over }]} kind="new" />);
    expect(row({ mode: "Hybrid", salary: "₹12–18 LPA" })).toContain("Acme · Pune · Hybrid · ₹12–18 LPA");
    expect(row({})).toContain("Acme · Pune<");
    expect(row({ place: "Remote", mode: "Remote" })).toContain(">Acme · Remote<");
  });
  it("says Company site for a company board, shows N of M skills only when given, and says View for a job site", () => {
    const html = renderToStaticMarkup(
      <FeedRows
        kind="new"
        jobs={[
          { ...sample[0], sourceText: "Company site", skillMatch: { have: 4, of: 5 } },
          { ...sample[1], applyLabel: "View", sourceLabel: "Remote OK", sourceText: "via Remote OK" },
        ]}
      />,
    );
    expect(html).toContain("Company site");
    expect(html).toContain("4 of 5 skills");
    expect(html.match(/ of \d skills/g)).toHaveLength(1);
    expect(html).toContain('aria-label="View Role 2 on Remote OK"');
  });
  it("New job rows have no match line but can still be hidden", () => {
    const plain = sample.map(
      ({ matchedTerms, ...rest }) => (void matchedTerms, rest),
    );
    const html = renderToStaticMarkup(<FeedRows jobs={plain} kind="new" />);
    expect(html).toContain("Hide Role 1");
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

describe("what a job row says", () => {
  it("writes a yearly salary short, and leaves out an amount that cannot be a yearly figure", () => {
    expect(formatSalary(1_200_000, 1_800_000, "INR")).toBe("₹12–18 LPA");
    expect(formatSalary(1_250_000, 1_250_000, "INR")).toBe("₹12.5 LPA");
    expect(formatSalary(120_000, 150_000, "USD")).toBe("$120k–150k");
    expect(formatSalary(120_000, null, "USD")).toBe("$120k+");
    expect(formatSalary(null, 1_800_000, "INR")).toBe("Up to ₹18 LPA");
    expect(formatSalary(95_000, 95_400, "GBP")).toBe("£95k");
    // Monthly or hourly figures are not shown as a year.
    expect(formatSalary(60_000, 90_000, "INR")).toBe("");
    expect(formatSalary(150_000, 180_000, "INR")).toBe(""); // could be a month in rupees, not 1.5 LPA
    expect(formatSalary(45, 60, "USD")).toBe("");
    expect(formatSalary(5_000, 8_000, "USD")).toBe("");
    expect(formatSalary(null, null, "USD")).toBe("");
    expect(formatSalary(120_000, 150_000, null)).toBe("");
  });
  it("counts how long ago in hours and days from when Lettr first saw the job", () => {
    const now = new Date("2026-12-17T12:00:00Z");
    expect(postedShort("2026-12-17T11:40:00Z", now)).toBe("just now");
    expect(postedShort("2026-12-17T07:00:00Z", now)).toBe("5h ago");
    expect(postedShort("2026-12-14T11:00:00Z", now)).toBe("3d ago");
    expect(postedShort("2026-10-01T00:00:00Z", now)).toBe("30+ d ago");
  });
  it("counts the job's top five skills that the resume has, and says nothing when it cannot say it honestly", () => {
    const job = ["SQL", "Power BI", "Excel", "Python", "Tableau", "Spark"];
    expect(skillMatch(job, ["sql", "excel", "python", "go"])).toEqual({ have: 3, of: 5 });
    expect(skillMatch(["SQL", "Excel"], ["sql"])).toBeNull();
    expect(skillMatch(job, [])).toBeNull();
  });
  it("calls a company's own board Company site and a job site via its name", () => {
    expect(sourceLine("greenhouse:stripe")).toEqual({ text: "Company site", companySite: true });
    expect(sourceLine("remoteok:feed")).toEqual({ text: "via Remote OK", companySite: false });
    expect(sourceLine("usajobs:feed")).toEqual({ text: "via USAJOBS", companySite: false });
    expect(sourceLine("unknown:x")).toEqual({ text: "via the source site", companySite: false });
  });
  it("builds a row from a listed job: Apply for a company board, View for a job site", () => {
    const base = {
      slug: "s", title: "Data Analyst", companyName: "Acme", locationText: "Pune", remote: false,
      applyUrl: "https://x.example.com/1", firstSeenAt: new Date("2026-12-17T08:00:00Z"),
      salaryMin: 1_200_000, salaryMax: 1_800_000, currency: "INR", workMode: "hybrid",
      skillTokens: ["sql", "excel", "python"],
    };
    const now = new Date("2026-12-17T12:00:00Z");
    const a = toFeedJob({ ...base, source: "greenhouse:acme" }, now, undefined, ["SQL"]);
    expect(a).toMatchObject({ mode: "Hybrid", salary: "₹12–18 LPA", postedShort: "4h ago", sourceText: "Company site", applyLabel: "Apply", skillMatch: { have: 1, of: 3 } });
    const b = toFeedJob({ ...base, source: "remoteok:feed", workMode: null, remote: true }, now);
    expect(b).toMatchObject({ mode: "Remote", sourceText: "via Remote OK", applyLabel: "View" });
    expect(b.skillMatch).toBeUndefined();
  });
});

describe("Home tabs", () => {
  it("offers the member's own country first, then India and the USA, and falls back to it", () => {
    expect(homeCountries("IN")).toEqual(["IN", "US"]);
    expect(homeCountries("US")).toEqual(["US", "IN"]);
    expect(homeCountries("GB")).toEqual(["GB", "IN", "US"]);
    expect(homeCountries(null)).toEqual(["IN", "US"]);
    expect(parseHomeCountry("us", "IN")).toBe("US");
    expect(parseHomeCountry("ZZ", "US")).toBe("US");
    expect(parseHomeCountry(undefined, "GB")).toBe("GB");
    expect(parseHomeTab("latest")).toBe("latest");
    expect(parseHomeTab("nope")).toBe("for-you");
    expect(homeSeeAllHref("latest", "US")).toBe("/jobs?country=US");
    expect(homeSeeAllHref("remote", "US")).toBe("/jobs?remote=1");
    expect(homeSeeAllHref("fresher", "IN")).toBe("/jobs?country=IN&experience=fresher");
  });
  it("Fresher shows only jobs read as fresher; Latest leaves out jobs the member hid or saved", async () => {
    const userId = randomUUID();
    await pool.query("INSERT INTO users (id, email, name, password_hash) VALUES ($1, $2, 'T', 'x')", [userId, `${userId}@example.test`]);
    try {
      const mk = async (title: string, level: string | null) => {
        const id = await job({ title, country: "US" });
        await pool.query("UPDATE jobs SET experience_level = $2 WHERE id = $1", [id, level]);
        return id;
      };
      const fresher = await mk("Fresh Grad Analyst", "fresher");
      const senior = await mk("Senior Analyst", "5+");
      const unknown = await mk("Plain Analyst", null);
      const titles = async (tab: "latest" | "fresher") => (await homeFeed(tab, "US", userId, 50, NOW)).map((j) => j.title);
      expect(await titles("fresher")).toEqual(["Fresh Grad Analyst"]);
      expect(await titles("latest")).toEqual(expect.arrayContaining(["Fresh Grad Analyst", "Senior Analyst", "Plain Analyst"]));
      const slugOf = async (id: string) => (await pool.query("SELECT slug FROM jobs WHERE id = $1", [id])).rows[0].slug as string;
      expect(await hideJob(userId, await slugOf(senior), NOW)).toBe("hidden");
      expect(await titles("latest")).not.toContain("Senior Analyst");
      await pool.query("INSERT INTO job_matches (id, user_id, job_id, state) VALUES (gen_random_uuid()::text, $1, $2, 'saved')", [userId, unknown]);
      expect(await titles("latest")).not.toContain("Plain Analyst");
      // A saved job is kept: hiding it does nothing, and a job that does not exist cannot be hidden.
      expect(await hideJob(userId, await slugOf(unknown), NOW)).toBe("saved");
      expect(await hideJob(userId, "no-such-job", NOW)).toBe("missing");
      // A suggested job becomes dismissed; a job that is no longer listed cannot be hidden; another member is unaffected.
      const sugg = await mk("Suggested Analyst", null);
      await pool.query("INSERT INTO job_matches (id, user_id, job_id, state, suggested_on) VALUES (gen_random_uuid()::text, $1, $2, 'suggested', current_date)", [userId, sugg]);
      expect(await hideJob(userId, await slugOf(sugg), NOW)).toBe("hidden");
      expect((await pool.query("SELECT state FROM job_matches WHERE user_id = $1 AND job_id = $2", [userId, sugg])).rows[0].state).toBe("dismissed");
      const gone = await mk("Expired Analyst", null);
      await pool.query("UPDATE jobs SET status = 'expired' WHERE id = $1", [gone]);
      expect(await hideJob(userId, await slugOf(gone), NOW)).toBe("missing");
      const other = randomUUID();
      await pool.query("INSERT INTO users (id, email, name, password_hash) VALUES ($1, $2, 'O', 'x')", [other, `${other}@example.test`]);
      try {
        expect((await homeFeed("latest", "US", other, 50, NOW)).map((j) => j.title)).toContain("Senior Analyst");
      } finally {
        await pool.query("DELETE FROM users WHERE id = $1", [other]);
      }
      // A job in the member's tracker is left out of Latest too.
      const tracked = await mk("Tracked Analyst", null);
      await pool.query("INSERT INTO job_applications (id, user_id, company, role, status, job_id) VALUES (gen_random_uuid()::text, $1, 'Feed Co', 'Tracked Analyst', 'saved', $2)", [userId, tracked]);
      expect(await titles("latest")).not.toContain("Tracked Analyst");
      expect(await titles("fresher")).toEqual(["Fresh Grad Analyst"]);
      void fresher;
    } finally {
      await pool.query("DELETE FROM users WHERE id = $1", [userId]);
    }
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
