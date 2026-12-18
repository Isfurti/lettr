import { describe, it, expect, afterAll, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { randomUUID } from "node:crypto";
import pool from "@/lib/db";
import { ingestFeed } from "@/lib/jobs/ingest";
import { PAGE_SIZE, filtersToQuery, parseFilters, searchJobs } from "@/lib/jobs-search";
import type { RawJob } from "@/lib/jobs/types";

let signedInAs: { id: string } | null = null;
vi.mock("@/lib/auth", () => ({ auth: async () => (signedInAs ? { user: signedInAs } : null) }));
vi.mock("@/components/SiteHeader", () => ({ SiteHeader: ({ signedIn }: { signedIn: boolean }) => (signedIn ? "MEMBER-HEADER" : "PUBLIC-HEADER") }));
vi.mock("@/components/PublicNav", () => ({ PublicNav: () => null }));
vi.mock("@/components/Footer", () => ({ Footer: () => null }));
// The row buttons ask the browser session who is looking; in static markup nobody is signed in.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "unauthenticated" }), signIn: vi.fn(), signOut: vi.fn() }));

const sources: string[] = [];
function newSource(provider = "greenhouse"): string {
  const s = `${provider}:t${randomUUID().slice(0, 8)}`;
  sources.push(s);
  return s;
}
afterAll(async () => {
  await pool.query("DELETE FROM jobs WHERE source = ANY($1)", [sources]);
  await pool.query("DELETE FROM job_source_runs WHERE source = ANY($1)", [sources]);
  await pool.end();
});

// A word no other test uses, so these checks ignore whatever else is in the table.
const word = () => `zq${randomUUID().replace(/-/g, "").slice(0, 10)}`;
const now = new Date();

function job(n: number, over: Partial<RawJob> = {}): RawJob {
  return {
    sourceJobId: `j${n}`,
    companyName: "Acme",
    title: `Analyst ${n}`,
    locationText: "Pune, India",
    applyUrl: `https://example.com/${n}`,
    description: "Build dashboards.",
    ...over,
  };
}
async function load(source: string, jobs: RawJob[], at = now) {
  await ingestFeed({ source, policy: "full", fetchJobs: async () => jobs, now: at });
}
const f = (over: Partial<ReturnType<typeof parseFilters>> = {}) => ({ ...parseFilters({}), ...over });

describe("parseFilters", () => {
  it("cleans the address bar and never throws", () => {
    expect(parseFilters({})).toEqual({ q: "", place: "", remote: false, country: "", page: 1 });
    const p = parseFilters({ q: ["  data   analyst ", "x"], place: "Pune\u0000", country: "in", remote: "1", page: "3" });
    expect(p).toEqual({ q: "data analyst", place: "Pune", remote: true, country: "IN", page: 3 });
    expect(parseFilters({ country: "India", page: "-4" })).toMatchObject({ country: "", page: 1 });
    expect(parseFilters({ page: "abc" }).page).toBe(1);
    expect(parseFilters({ page: "99999" }).page).toBe(50);
    expect(parseFilters({ q: "a".repeat(500) }).q).toHaveLength(100);
  });
  it("round-trips into an address", () => {
    expect(filtersToQuery({})).toBe("");
    expect(filtersToQuery(f({ q: "sql", remote: true, country: "IN" }), 2)).toBe("?q=sql&country=IN&remote=1&page=2");
  });
});

describe("searchJobs", () => {
  it("finds by keyword, ranks a title match above a description match", async () => {
    const w = word();
    const source = newSource();
    await load(source, [
      job(1, { title: "Cook", description: `We use ${w} daily.` }),
      job(2, { title: `${w} Engineer`, description: "Other." }),
      job(3, { title: "Unrelated", description: "Nothing." }),
    ]);
    const r = await searchJobs(f({ q: w }), now);
    expect(r.total).toBe(2);
    expect(r.jobs.map((j) => j.title)).toEqual([`${w} Engineer`, "Cook"]);
  });

  it("filters by place (treating % and _ as plain text), remote and country", async () => {
    const w = word();
    const source = newSource();
    await load(source, [
      job(1, { title: `${w} A`, locationText: "Pune, India" }),
      job(2, { title: `${w} B`, locationText: "Austin, TX", remote: true, countryCode: "US" }),
      job(3, { title: `${w} C`, locationText: "100% Remote" }),
    ]);
    expect((await searchJobs(f({ q: w, place: "pune" }), now)).jobs.map((j) => j.title)).toEqual([`${w} A`]);
    expect((await searchJobs(f({ q: w, place: "%" }), now)).jobs.map((j) => j.title)).toEqual([`${w} C`]);
    expect((await searchJobs(f({ q: w, place: "_" }), now)).total).toBe(0);
    expect((await searchJobs(f({ q: w, remote: true }), now)).jobs.map((j) => j.title)).toEqual([`${w} B`]);
    const us = await searchJobs(f({ q: w, country: "US" }), now);
    expect(us.jobs.map((j) => j.title)).toEqual([`${w} B`]);
  });

  it("never lists expired, removed or hidden jobs", async () => {
    const w = word();
    const source = newSource();
    await load(source, [job(1, { title: `${w} live` }), job(2, { title: `${w} gone` }), job(3, { title: `${w} old` }), job(4, { title: `${w} scam` })]);
    await pool.query("UPDATE jobs SET status = 'removed' WHERE source = $1 AND source_job_id = 'j2'", [source]);
    await pool.query("UPDATE jobs SET expires_at = $2 WHERE source = $1 AND source_job_id = 'j3'", [source, new Date(now.getTime() - 1000)]);
    await pool.query("UPDATE jobs SET status = 'hidden' WHERE source = $1 AND source_job_id = 'j4'", [source]);
    const r = await searchJobs(f({ q: w }), now);
    expect(r.jobs.map((j) => j.title)).toEqual([`${w} live`]);
    expect(r.total).toBe(1);
  });

  it("shows two copies of one job once, the earliest", async () => {
    const w = word();
    const a = newSource();
    const b = newSource("lever");
    const same = { title: `${w} Analyst`, companyName: "Dup Co", locationText: "Pune, India" };
    await load(a, [job(1, same)], new Date(now.getTime() - 3600_000));
    await load(b, [job(1, same)], now);
    const r = await searchJobs(f({ q: w }), now);
    expect(r.total).toBe(1);
    expect(r.jobs[0].source).toBe(a);
  });

  it("pages the results", async () => {
    const w = word();
    const source = newSource();
    await load(source, Array.from({ length: PAGE_SIZE + 3 }, (_, i) => job(i, { title: `${w} Role ${i}` })));
    const p1 = await searchJobs(f({ q: w, page: 1 }), now);
    const p2 = await searchJobs(f({ q: w, page: 2 }), now);
    expect([p1.total, p1.jobs.length, p2.jobs.length]).toEqual([PAGE_SIZE + 3, PAGE_SIZE, 3]);
    expect(new Set([...p1.jobs, ...p2.jobs].map((j) => j.id)).size).toBe(PAGE_SIZE + 3);
  });

  it("does not choke on search syntax", async () => {
    for (const q of [`"`, `a OR`, `-`, `(((`, `C++`, `.NET`, `'; DROP TABLE jobs; --`]) {
      await expect(searchJobs(f({ q }), now)).resolves.toBeTruthy();
    }
  });
});

describe("/jobs page", () => {
  const render = async (sp: Record<string, string> = {}) => {
    const { default: Page } = await import("@/app/jobs/page");
    return renderToStaticMarkup(await Page({ searchParams: Promise.resolve(sp) }));
  };

  it("puts the job titles, company and source in the server-rendered markup", async () => {
    const w = word();
    const source = newSource("remoteok");
    await load(source, [job(1, { title: `${w} Designer`, companyName: "Pixel Co" })]);
    const html = await render({ q: w });
    expect(html).toContain(`${w} Designer`);
    expect(html).toContain("Pixel Co");
    // A job site is credited with a link; the apply button says View because it opens that site's page.
    expect(html).toMatch(/via\s*<a href="https:\/\/remoteok\.com"/);
    expect(html).toContain('aria-label="View ' + `${w} Designer` + ' on Remote OK"');
    expect(html).toContain("Tailor my resume");
    expect(html).toMatch(/href="\/jobs\/[^"]+"/);
    expect(html).toContain("1 job for " + w);
  });

  it("says Company site for a company's own board and shows the pay, work mode and hours ago", async () => {
    const w = word();
    const source = newSource("greenhouse");
    await load(source, [
      job(1, { title: `${w} Analyst`, companyName: "Board Co", locationText: "Pune (Hybrid)", salaryMin: 1_200_000, salaryMax: 1_800_000, currency: "INR", countryCode: "IN" }),
    ]);
    const html = await render({ q: w });
    expect(html).toContain("Board Co · Pune (Hybrid) · ₹12–18 LPA");
    expect(html).toContain("Company site");
    expect(html).toContain('aria-label="Apply ' + `${w} Analyst` + ' on Greenhouse"');
    expect(html).toMatch(/\d+h ago|just now|\dd ago/);
  });

  it("shows N of 5 skills only to a member whose resume has skills", async () => {
    const w = word();
    const source = newSource("greenhouse");
    await load(source, [job(1, { title: `${w} Analyst`, description: "We use SQL, Excel, Python, Tableau and Power BI every day. SQL SQL Excel Python." })]);
    signedInAs = null;
    expect(await render({ q: w })).not.toMatch(/of \d skills/);
    const userId = randomUUID();
    await pool.query("INSERT INTO users (id, email, name, password_hash) VALUES ($1, $2, 'S', 'x')", [userId, `${userId}@example.test`]);
    await pool.query("INSERT INTO search_profiles (user_id, skills) VALUES ($1, $2)", [userId, ["sql", "python"]]);
    signedInAs = { id: userId };
    try {
      const html = await render({ q: w });
      expect(html).toContain("MEMBER-HEADER");
      expect(html).toMatch(/\d of \d skills/);
    } finally {
      signedInAs = null;
      await pool.query("DELETE FROM users WHERE id = $1", [userId]);
    }
  });

  it("says so when nothing matches, and offers a way back", async () => {
    const html = await render({ q: word(), experience: "fresher" });
    expect(html).toContain("No jobs match that search.");
    expect(html).toContain("Clear all filters");
    // With keywords only there is no filter to clear.
    expect(await render({ q: word() })).not.toContain("Clear all filters");
  });

  it("has the design's filters, each a link that keeps the others and goes back to the first page", async () => {
    const w = word();
    const source = newSource("greenhouse");
    await load(source, [job(1, { title: `${w} A`, locationText: "Pune, India", countryCode: "IN" }), job(2, { title: `${w} B`, locationText: "Pune, India", countryCode: "IN" })]);
    const html = await render({ q: w, country: "IN", experience: "fresher", page: "2" });
    for (const g of ["Date posted", "Work mode", "Experience", "Posted by", "Salary (LPA)", "City", "Country"]) expect(html).toContain(`>${g}<`);
    expect(html).toContain("Last 24 hours");
    expect(html).toContain("Company site");
    expect(html).toContain("Other sources");
    expect(html).not.toContain("Posted on Lettr");
    // Turning Hybrid on keeps keywords, country and experience and drops the page.
    const hybrid = html.match(/href="([^"]*mode=hybrid[^"]*)"/)?.[1] ?? "";
    expect(hybrid).toContain("q=" + w);
    expect(hybrid).toContain("country=IN");
    expect(hybrid).toContain("experience=fresher");
    expect(hybrid).not.toContain("page=");
    // A chosen filter is marked, and Clear all keeps the keywords only.
    expect(html).toMatch(/<span class="font-bold">Fresher<span class="sr-only"> \(selected\)<\/span>/);
    expect(html.match(/href="([^"]*)"[^>]*>Clear all</)?.[1]).toBe(`/jobs?q=${w}`);
    // The salary bands (rupees) are only offered for India.
    expect(await render({ q: w })).not.toContain("Salary (LPA)");
  });

  it("filters by work mode, experience, date, pay band and who posted it", async () => {
    const w = word();
    const gh = newSource("greenhouse");
    const rok = newSource("remoteok");
    await load(gh, [
      job(1, { title: `${w} Hybrid Fresher`, locationText: "Pune (Hybrid)", description: "0-1 years of experience.", salaryMin: 400_000, salaryMax: 500_000, currency: "INR", countryCode: "IN" }),
      job(2, { title: `${w} Senior Remote`, locationText: "Remote", remote: true, description: "6 years of experience.", salaryMin: 2_000_000, salaryMax: 2_400_000, currency: "INR", countryCode: "IN" }),
    ]);
    await load(rok, [job(3, { title: `${w} Board Job`, remote: true, locationText: "Remote" })]);
    const titles = (r: { jobs: { title: string }[] }) => r.jobs.map((j) => j.title).sort();
    const run = (over: Record<string, unknown>) => searchJobs({ ...parseFilters({ q: w }), ...over } as ReturnType<typeof parseFilters>, now);
    expect(titles(await run({ mode: ["hybrid"] }))).toEqual([`${w} Hybrid Fresher`]);
    expect(titles(await run({ mode: ["remote"] }))).toEqual([`${w} Board Job`, `${w} Senior Remote`]);
    expect(titles(await run({ experience: ["fresher"] }))).toEqual([`${w} Hybrid Fresher`]);
    expect(titles(await run({ experience: ["5+"] }))).toEqual([`${w} Senior Remote`]);
    expect(titles(await run({ salary: ["3-6"] }))).toEqual([`${w} Hybrid Fresher`]);
    expect(titles(await run({ salary: ["15+"] }))).toEqual([`${w} Senior Remote`]);
    expect(titles(await run({ salary: ["none"] }))).toEqual([`${w} Board Job`]);
    expect(titles(await run({ by: "company" }))).toEqual([`${w} Hybrid Fresher`, `${w} Senior Remote`]);
    expect(titles(await run({ by: "other" }))).toEqual([`${w} Board Job`]);
    expect(titles(await run({ posted: 1 }))).toHaveLength(3);
    const old = new Date(now.getTime() - 3 * 86_400_000);
    await pool.query("UPDATE jobs SET first_seen_at = $2 WHERE source = $1 AND source_job_id = 'j1'", [gh, old]);
    expect(titles(await run({ posted: 1 }))).not.toContain(`${w} Hybrid Fresher`);
    expect(titles(await run({ posted: 7 }))).toContain(`${w} Hybrid Fresher`);
  });

  it("sorts newest first on request, and 'Show more jobs' keeps the rows already shown", async () => {
    const w = word();
    const source = newSource("greenhouse");
    const many = Array.from({ length: PAGE_SIZE + 5 }, (_, i) => job(i + 1, { title: `${w} Role ${i + 1}` }));
    await load(source, many);
    const first = await render({ q: w });
    expect(first).toContain(`${PAGE_SIZE + 5} jobs for ${w}`);
    expect(first.match(/href="\/jobs\/[^"]+\/tailor"/g)).toHaveLength(PAGE_SIZE);
    expect(first).toContain("Show more jobs");
    const more = first.match(/<a[^>]*>Show more jobs<\/a>/)?.[0].match(/href="([^"]*)"/)?.[1] ?? "";
    expect(more).toBe(`/jobs?q=${w}&amp;page=2`);
    const second = await render({ q: w, page: "2" });
    expect(second.match(/href="\/jobs\/[^"]+\/tailor"/g)).toHaveLength(PAGE_SIZE + 5);
    expect(second).not.toContain("Show more jobs");
    expect(first).toContain("Best match");
    expect(first).toContain("Newest first");
    expect(first).toContain(`href="/jobs?q=${w}&amp;sort=new"`);
  });

  it("offers an email alert for the search, and city links from the jobs listed", async () => {
    const w = word();
    const source = newSource("greenhouse");
    await load(source, [job(1, { title: `${w} A`, locationText: "Zorbaville, India" })]);
    const html = await render({ q: w, experience: "fresher" });
    expect(html).toContain("Get this search by email");
    expect(html).toContain(`href="/jobs/alerts?q=${w}&amp;experience=fresher"`);
    expect(await render({ q: w })).toMatch(/href="[^"]*place=Zorbaville[^"]*"/);
  });

  it("indexes plain /jobs and marks narrower searches noindex", async () => {
    const { generateMetadata } = await import("@/app/jobs/page");
    const plain = await generateMetadata({ searchParams: Promise.resolve({}) });
    expect(plain.robots).toBeUndefined();
    expect(plain.alternates?.canonical).toBe("/jobs");
    const kw = await generateMetadata({ searchParams: Promise.resolve({ q: "sql" }) });
    expect(kw.robots).toMatchObject({ index: false });
    const place = await generateMetadata({ searchParams: Promise.resolve({ place: "Pune" }) });
    expect(place.robots).toBeUndefined();
    for (const sp of [{ experience: "fresher" }, { mode: "remote" }, { posted: "7" }, { by: "company" }, { sort: "new" }, { page: "2" }]) {
      expect((await generateMetadata({ searchParams: Promise.resolve(sp) })).robots, JSON.stringify(sp)).toMatchObject({ index: false });
    }
  });
});

describe("filters in the address", () => {
  it("reads and writes the new filters, dropping anything unknown", () => {
    const p = parseFilters({ country: "IN", experience: "fresher,bogus,5+", mode: "hybrid", salary: "3-6,x", posted: "7", by: "company", sort: "new" });
    expect(p).toMatchObject({ experience: ["fresher", "5+"], mode: ["hybrid"], salary: ["3-6"], posted: 7, by: "company", sort: "new" });
    expect(filtersToQuery(p)).toBe("?country=IN&experience=fresher%2C5%2B&mode=hybrid&salary=3-6&posted=7&by=company&sort=new");
    expect(parseFilters({ posted: "30", by: "x", sort: "old" })).toEqual(parseFilters({}));
  });
});

describe("salary bands", () => {
  it("are only kept for India, because they are rupees", () => {
    expect(parseFilters({ country: "IN", salary: "3-6" }).salary).toEqual(["3-6"]);
    expect(parseFilters({ country: "US", salary: "3-6" }).salary).toBeUndefined();
    expect(parseFilters({ salary: "3-6" }).salary).toBeUndefined();
  });

  it("agree with the rows: a figure the row hides is 'not disclosed', never in a band", async () => {
    const w = word();
    const source = newSource("greenhouse");
    await load(source, [
      job(1, { title: `${w} Shown`, salaryMin: 400_000, salaryMax: 500_000, currency: "INR", countryCode: "IN" }),
      job(2, { title: `${w} Monthly`, salaryMin: 30_000, salaryMax: 40_000, currency: "INR", countryCode: "IN" }),
      job(3, { title: `${w} NoCurrency`, salaryMin: 800_000, salaryMax: 900_000, countryCode: "IN" }),
      job(4, { title: `${w} NoPay`, countryCode: "IN" }),
    ]);
    const titles = async (salary: string[]) => (await searchJobs(f({ q: w, country: "IN", salary }), now)).jobs.map((j) => j.title.replace(`${w} `, "")).sort();
    expect(await titles(["3-6"])).toEqual(["Shown"]);
    expect(await titles(["0-3"])).toEqual([]);
    expect(await titles(["none"])).toEqual(["Monthly", "NoCurrency", "NoPay"]);
    expect(await titles(["3-6", "none"])).toEqual(["Monthly", "NoCurrency", "NoPay", "Shown"]);
  });
});

describe("the Search page, review fixes", () => {
  it("does not offer Show more at the last page the address allows", async () => {
    const { MAX_PAGE } = await import("@/lib/jobs-search");
    const w = word();
    const source = newSource("greenhouse");
    await load(source, Array.from({ length: PAGE_SIZE + 2 }, (_, i) => job(i, { title: `${w} Role ${i}` })));
    const render = async (sp: Record<string, string>) => {
      const { default: Page } = await import("@/app/jobs/page");
      return renderToStaticMarkup(await Page({ searchParams: Promise.resolve(sp) }));
    };
    const first = await render({ q: w });
    expect(first).toContain("Show more jobs");
    // Crawlers are told not to follow it: each step repeats the rows before it.
    expect(first).toMatch(/href="[^"]*page=2"[^>]*rel="nofollow"|rel="nofollow"[^>]*href="[^"]*page=2"/);
    expect(first).not.toContain('rel="next"');
    expect(MAX_PAGE).toBe(50);
    expect(await render({ q: w, page: String(MAX_PAGE) })).not.toContain("Show more jobs");
  });

  it("shows the email-alert box only when the search can be saved as an alert, and Clear all keeps the keywords", async () => {
    const { default: Page } = await import("@/app/jobs/page");
    const render = async (sp: Record<string, string>) => renderToStaticMarkup(await Page({ searchParams: Promise.resolve(sp) }));
    expect(await render({})).not.toContain("Get this search by email");
    expect(await render({ posted: "7" })).not.toContain("Get this search by email");
    const w = word();
    const empty = await render({ q: w, experience: "fresher" });
    expect(empty).toContain("No jobs match that search.");
    expect(empty.match(/href="([^"]*)"[^>]*>Clear all filters</)?.[1]).toBe(`/jobs?q=${w}`);
  });
});

describe("alerts keep the filters of the search they were made from", () => {
  it("salary and posted-by survive, and read back in words", async () => {
    const { alertQueryFrom, describeQuery } = await import("@/lib/job-alerts");
    const q = alertQueryFrom({ country: "IN", experience: ["fresher"], mode: ["hybrid"], salary: ["6-10"], by: "company" });
    expect(q).toMatchObject({ country: "IN", experience: ["fresher"], mode: ["hybrid"], salary: ["6-10"], by: "company" });
    expect(describeQuery(q!)).toBe("IN, fresher, hybrid, 6 to 10 LPA, company sites");
    // Without India the rupee bands mean nothing, so they are dropped and nothing is left to search for.
    expect(alertQueryFrom({ country: "US", salary: ["6-10"] })).toMatchObject({ country: "US" });
    expect(alertQueryFrom({ salary: ["6-10"] })).toBeNull();
  });
});

describe("job type and USA pay filters", () => {
  it("reads the type from the title and from statements about the role, and leaves the rest empty", async () => {
    const { jobTypeOf } = await import("@/lib/jobs/classify");
    const t = (title: string, description: string | null = null) => jobTypeOf({ title, description });
    expect(t("Data Analyst Intern")).toBe("internship");
    expect(t("Contract Data Engineer")).toBe("contract");
    expect(t("Data Analyst (Contract)")).toBe("contract");
    expect(t("Data Analyst - Contract")).toBe("contract");
    expect(t("Data Analyst, 6 month contract")).toBe("contract");
    expect(t("Data Analyst (Part-Time)")).toBe("part-time");
    expect(t("Data Analyst - Full Time")).toBe("full-time");
    expect(t("Data Analyst", "Employment type: Part-time")).toBe("part-time");
    expect(t("Data Analyst", "Job Type - Contractor")).toBe("contract");
    expect(t("Data Analyst", "This is a full-time position based in Austin.")).toBe("full-time");
    expect(t("Data Analyst", "We are hiring a contract analyst. This is a 6-month contract role.")).toBe("contract");
    expect(t("Data Analyst", "This is a paid internship for students.")).toBe("internship");
    // A passing mention is not a statement about the role.
    expect(t("Data Analyst", "Full-time employees get health benefits and 20 days of leave.")).toBeNull();
    expect(t("Data Analyst", "We do not hire contractors for this team.")).toBeNull();
    expect(t("Contract Management Specialist")).toBeNull();
    // Words that belong to another job's name say nothing about this job.
    for (const title of [
      "Senior Contract Negotiator",
      "Contractor Relations Manager",
      "Freelance Marketplace Engineer",
      "Temporary Housing Coordinator",
      "Intern Program Manager",
      "Internship Coordinator",
      "Recruiter, Internships",
      "Nurse - Full-time/Part-time",
    ]) {
      expect(t(title), title).toBeNull();
    }
    expect(t("Data Analyst", "We are looking for a contract manager to join us.")).toBeNull();
    expect(t("Data Analyst", "Our team supports temporary position holders.")).toBeNull();
    // Two different types in the text: not clear which, so none.
    expect(t("Data Analyst", "This is a full-time role. This is a contract position.")).toBeNull();
    expect(t("Data Analyst", "Contract position. This is a full-time role.")).toBe("full-time");
    expect(t("Data Analyst", null)).toBeNull();
  });

  it("stores the type, keeps it when a run has no description, and filters on it", async () => {
    const w = word();
    const gh = newSource("greenhouse");
    await load(gh, [
      job(1, { title: `${w} Full Time Analyst`, countryCode: "US", locationText: "Austin, TX" }),
      job(2, { title: `Contract Software Engineer ${w}`, countryCode: "US", locationText: "Austin, TX" }),
      job(3, { title: `${w} Plain Analyst`, countryCode: "US", locationText: "Austin, TX" }),
    ]);
    const titles = (r: { jobs: { title: string }[] }) => r.jobs.map((j) => j.title).sort();
    const run = (over: Record<string, unknown>) => searchJobs({ ...parseFilters({ q: w }), ...over } as ReturnType<typeof parseFilters>, now);
    expect(titles(await run({ type: ["full-time"] }))).toEqual([`${w} Full Time Analyst`]);
    expect(titles(await run({ type: ["full-time", "contract"] }))).toEqual([`Contract Software Engineer ${w}`, `${w} Full Time Analyst`]);
    const r = await run({ type: ["contract"] });
    expect(r.jobs[0].jobType).toBe("contract");
    // A run that only has the title (no description) must not wipe a type the description gave.
    await pool.query("UPDATE jobs SET job_type = 'part-time' WHERE source = $1 AND source_job_id = 'j3'", [gh]);
    await load(gh, [job(3, { title: `${w} Plain Analyst`, countryCode: "US", locationText: "Austin, TX", description: null })]);
    expect(titles(await run({ type: ["part-time"] }))).toEqual([`${w} Plain Analyst`]);
  });

  it("filters a USA search by yearly dollar pay, and only on shown figures", async () => {
    const w = word();
    const gh = newSource("greenhouse");
    const us = { countryCode: "US", locationText: "Austin, TX", currency: "USD" };
    await load(gh, [
      job(1, { title: `${w} Low`, ...us, salaryMin: 60_000, salaryMax: 80_000 }),
      job(2, { title: `${w} High`, ...us, salaryMin: 150_000, salaryMax: 190_000 }),
      job(3, { title: `${w} Hourly`, ...us, salaryMin: 45, salaryMax: 60 }), // hourly pay sent as if yearly is never shown, so never matched
      job(4, { title: `${w} Undisclosed`, ...us }),
    ]);
    const titles = (r: { jobs: { title: string }[] }) => r.jobs.map((j) => j.title).sort();
    const run = (over: Record<string, unknown>) => searchJobs({ ...parseFilters({ q: w, country: "US" }), ...over } as ReturnType<typeof parseFilters>, now);
    expect(titles(await run({ payMin: 100_000 }))).toEqual([`${w} High`]);
    expect(titles(await run({ payMax: 100_000 }))).toEqual([`${w} Low`]);
    expect(titles(await run({ payMin: 70_000, payMax: 160_000 }))).toEqual([`${w} High`, `${w} Low`]);
    expect(titles(await run({}))).toHaveLength(4);
  });

  it("puts type and pay in the address, and drops pay outside the USA", () => {
    const p = parseFilters({ country: "US", type: "contract,bogus,full-time", payMin: "50000", payMax: "x" });
    expect(p).toMatchObject({ type: ["contract", "full-time"], payMin: 50000 });
    expect(p.payMax).toBeUndefined();
    expect(filtersToQuery(p)).toBe("?country=US&type=contract%2Cfull-time&payMin=50000");
    expect(parseFilters({ country: "IN", payMin: "50000" }).payMin).toBeUndefined();
    expect(parseFilters({ country: "US", payMin: "99999999999" }).payMin).toBe(10_000_000);
  });

  it("keeps type and pay to the USA, puts a reversed pay range the right way round, and drops the rest", () => {
    expect(parseFilters({ country: "IN", type: "contract" }).type).toBeUndefined();
    expect(parseFilters({ type: "contract" }).type).toBeUndefined();
    expect(parseFilters({ country: "US", type: "contract,bogus" }).type).toEqual(["contract"]);
    const f = parseFilters({ country: "US", payMin: "120000", payMax: "60000" });
    expect([f.payMin, f.payMax]).toEqual([60000, 120000]);
    expect(parseFilters({ country: "IN", payMin: "60000" }).payMin).toBeUndefined();
  });

  it("adds the type column in its own migration after 0015, additive and safe to run twice", async () => {
    const { MIGRATIONS } = await import("@/lib/migrations");
    const ids = MIGRATIONS.map((x) => x.id);
    expect(ids.indexOf("0016_job_type")).toBe(ids.indexOf("0015_member_profile_contact_email") + 1);
    const sql = MIGRATIONS.find((x) => x.id === "0016_job_type")!.sql;
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS job_type TEXT/);
    expect(sql).not.toMatch(/DROP COLUMN|DROP TABLE|DELETE FROM|UPDATE /i);
    expect(sql).toMatch(/NOT VALID/); // every row is empty, so the check never scans the table
    await pool.query(sql);
    await pool.query(sql);
  });
});
