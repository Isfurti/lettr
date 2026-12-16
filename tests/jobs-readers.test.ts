import { describe, it, expect, afterAll, vi } from "vitest";
import pool from "@/lib/db";
import { greenhouse } from "@/lib/jobs/readers/greenhouse";
import { lever } from "@/lib/jobs/readers/lever";
import { ashby } from "@/lib/jobs/readers/ashby";
import { smartrecruiters, DETAIL_CAP } from "@/lib/jobs/readers/smartrecruiters";
import { workable } from "@/lib/jobs/readers/workable";
import { recruitee } from "@/lib/jobs/readers/recruitee";
import { remoteok } from "@/lib/jobs/readers/remoteok";
import { jobicy } from "@/lib/jobs/readers/jobicy";
import { arbeitnow } from "@/lib/jobs/readers/arbeitnow";
import { usajobs } from "@/lib/jobs/readers/usajobs";
import { PROVIDERS, providerOf, sourceCredit, sourceKey } from "@/lib/jobs/sources";
import { inferCountry, inferRemote } from "@/lib/jobs/places";
import { normalizeJob } from "@/lib/jobs/normalize";
import { ingestFeed } from "@/lib/jobs/ingest";
import type { JsonGetter } from "@/lib/jobs/http";

/** A getter that serves saved feeds by address and fails loudly for any address it was not given. */
function saved(map: Record<string, unknown>): JsonGetter & { calls: string[] } {
  const calls: string[] = [];
  const fn = (async (url: string) => {
    calls.push(url);
    if (!(url in map)) throw new Error(`HTTP 404 (${url})`);
    const v = map[url];
    if (v instanceof Error) throw v;
    return v;
  }) as JsonGetter & { calls: string[] };
  fn.calls = calls;
  return fn;
}

const created: string[] = [];
afterAll(async () => {
  if (created.length) {
    await pool.query("DELETE FROM jobs WHERE source = ANY($1)", [created]);
    await pool.query("DELETE FROM job_source_runs WHERE source = ANY($1)", [created]);
  }
  await pool.end();
});

describe("places", () => {
  it("finds a country from the words a source uses, and is silent when unsure", () => {
    expect(inferCountry("Pune, India")).toBe("IN");
    expect(inferCountry("Bengaluru")).toBe("IN");
    expect(inferCountry("Austin, TX")).toBe("US");
    for (const p of ["Thane", "Mohali, Punjab", "Vadodara", "Goa", "Delhi NCR", "Mangaluru", "Guwahati", "Patna"]) {
      expect(inferCountry(p)).toBe("IN");
    }
    expect(inferCountry("Bengaluru or Singapore")).toBeNull();
    expect(inferCountry("Indianapolis, IN")).toBe("US");
    expect(inferCountry("San Francisco")).toBe("US");
    expect(inferCountry("London")).toBe("GB");
    expect(inferCountry("USA")).toBe("US");
    expect(inferCountry("Berlin, Germany")).toBe("DE");
    expect(inferCountry("India or United States")).toBeNull();
    expect(inferCountry("Remote")).toBeNull();
    expect(inferCountry("Anywhere")).toBeNull();
    expect(inferCountry("Indianapolis, IN")).toBe("US"); // IN after a comma is the state, not India
    expect(inferCountry(null)).toBeNull();
  });
  it("detects remote", () => {
    expect(inferRemote("Remote - EMEA")).toBe(true);
    expect(inferRemote("Pune, India")).toBe(false);
    expect(inferRemote("Pune", "Work from home")).toBe(true);
  });
});

describe("Greenhouse reader", () => {
  const feed = {
    jobs: [
      { id: 127817, title: "Data Analyst", updated_at: "2026-12-01T10:00:00-05:00", location: { name: "Bengaluru, India" }, absolute_url: "https://boards.greenhouse.io/acme/jobs/127817", content: "&lt;p&gt;Use &lt;b&gt;SQL&lt;/b&gt; daily.&lt;/p&gt;", company_name: "Acme Corp" },
      { id: 2, title: "Designer", location: { name: "Remote - US" }, absolute_url: "https://boards.greenhouse.io/acme/jobs/2", content: "" },
    ],
    meta: { total: 2 },
  };
  it("reads the board, with the company name from the feed or the config", async () => {
    const get = saved({ "https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true": feed });
    const jobs = await greenhouse({ provider: "greenhouse", board: "acme", company: "Acme" }, get);
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({ sourceJobId: "127817", companyName: "Acme Corp", title: "Data Analyst", countryCode: "IN", remote: false });
    expect(jobs[1]).toMatchObject({ companyName: "Acme", remote: true });
    const n = normalizeJob(jobs[0], "full")!;
    expect(n.descriptionText).toBe("Use SQL daily.");
  });
});

describe("Lever reader", () => {
  const feed = [
    { id: "abc-1", text: "Backend Engineer", hostedUrl: "https://jobs.lever.co/acme/abc-1", applyUrl: "https://jobs.lever.co/acme/abc-1/apply", categories: { location: "London", team: "Eng" }, workplaceType: "hybrid", country: "GB", descriptionPlain: "Build APIs.", lists: [{ text: "Requirements", content: "<li>Node.js</li>" }], salaryRange: { min: 90000, max: 120000, currency: "GBP", interval: "per-year-salary" } },
    { id: "abc-2", text: "Support Lead", hostedUrl: "https://jobs.lever.co/acme/abc-2", categories: { location: "Remote" }, workplaceType: "remote", descriptionPlain: "Help users.", salaryRange: { min: 5000, max: 6000, currency: "USD", interval: "per-month-salary" } },
  ];
  it("reads postings, salary and remote", async () => {
    const jobs = await lever({ provider: "lever", board: "acme", company: "Acme" }, saved({ "https://api.lever.co/v0/postings/acme?mode=json": feed }));
    expect(jobs[0]).toMatchObject({ sourceJobId: "abc-1", title: "Backend Engineer", countryCode: "GB", salaryMin: 90000, salaryMax: 120000, currency: "GBP", applyUrl: "https://jobs.lever.co/acme/abc-1" });
    expect(jobs[0].description).toContain("Node.js");
    expect(jobs[1]).toMatchObject({ remote: true, salaryMin: 60000, salaryMax: 72000 }); // monthly pay becomes yearly
  });
  it("falls back to the EU host, and keeps the first error when both fail", async () => {
    const eu = saved({ "https://api.eu.lever.co/v0/postings/acme?mode=json": feed });
    expect(await lever({ provider: "lever", board: "acme" }, eu)).toHaveLength(2);
    await expect(lever({ provider: "lever", board: "nope" }, saved({}))).rejects.toThrow(/api\.lever\.co/);
  });
});

describe("Ashby reader", () => {
  const feed = {
    jobs: [
      { id: "u1", title: "Product Designer", location: "San Francisco, CA", isRemote: false, descriptionHtml: "<p>Design things.</p>", jobUrl: "https://jobs.ashbyhq.com/acme/u1", isListed: true, address: { postalAddress: { addressCountry: "United States" } }, compensation: { summaryComponents: [{ compensationType: "Salary", interval: "1 YEAR", currencyCode: "USD", minValue: 150000, maxValue: 190000 }, { compensationType: "EquityPercentage", minValue: 0.1 }] } },
      { id: "u2", title: "Hidden role", location: "Remote", isListed: false, jobUrl: "https://jobs.ashbyhq.com/acme/u2" },
      { id: "u3", title: "Ops", location: "Remote", isRemote: true, descriptionPlain: "Run ops.", jobUrl: "https://jobs.ashbyhq.com/acme/u3" },
    ],
  };
  it("reads listed postings only, with country, salary and remote", async () => {
    const jobs = await ashby({ provider: "ashby", board: "acme", company: "Acme" }, saved({ "https://api.ashbyhq.com/posting-api/job-board/acme?includeCompensation=true": feed }));
    expect(jobs.map((j) => j.sourceJobId)).toEqual(["u1", "u3"]);
    expect(jobs[0]).toMatchObject({ companyName: "Acme", countryCode: "US", salaryMin: 150000, salaryMax: 190000, currency: "USD", remote: false });
    expect(jobs[1].remote).toBe(true);
  });
});

describe("SmartRecruiters reader", () => {
  const list = { offset: 0, limit: 100, totalFound: 2, content: [
    { id: "7439", name: "Accountant", company: { identifier: "acme", name: "Acme Ltd" }, location: { city: "Pune", region: "MH", country: "in", remote: false } },
    { id: "7440", name: "Recruiter", company: { name: "Acme Ltd" }, location: { city: "Remote", country: "us", remote: true } },
  ] };
  it("reads the list and each detail", async () => {
    const get = saved({
      "https://api.smartrecruiters.com/v1/companies/acme/postings?limit=100&offset=0": list,
      "https://api.smartrecruiters.com/v1/companies/acme/postings/7439": { postingUrl: "https://jobs.smartrecruiters.com/acme/7439-accountant", jobAd: { sections: { jobDescription: { text: "Do the books." }, qualifications: { text: "CA preferred" } } } },
      "https://api.smartrecruiters.com/v1/companies/acme/postings/7440": new Error("HTTP 500"),
    });
    const jobs = await smartrecruiters({ provider: "smartrecruiters", board: "acme" }, get);
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({ sourceJobId: "7439", companyName: "Acme Ltd", countryCode: "IN", applyUrl: "https://jobs.smartrecruiters.com/acme/7439-accountant" });
    expect(jobs[0].description).toContain("Do the books.");
    expect(jobs[1]).toMatchObject({ remote: true, countryCode: "US", description: null }); // a failed detail does not drop the job
    expect(jobs[1].applyUrl).toBe("https://jobs.smartrecruiters.com/acme/7440");
  });
  it("fetches at most the capped number of details", async () => {
    const content = Array.from({ length: 60 }, (_, i) => ({ id: String(i), name: `Job ${i}`, location: {} }));
    const get = saved({ "https://api.smartrecruiters.com/v1/companies/big/postings?limit=100&offset=0": { totalFound: 60, content } });
    const jobs = await smartrecruiters({ provider: "smartrecruiters", board: "big" }, get).catch(() => []);
    expect(jobs.length).toBe(60);
    expect(get.calls.filter((u) => /postings\/\d+$/.test(u))).toHaveLength(DETAIL_CAP);
  });
});

describe("Workable reader", () => {
  it("reads the account widget", async () => {
    const feed = { name: "Acme Studio", jobs: [{ shortcode: "ABC123", title: "QA Engineer", city: "Lisbon", country: "Portugal", telecommuting: false, description: "<p>Test things.</p>", url: "https://apply.workable.com/acme/j/ABC123/", locations: [{ countryCode: "PT" }] }, { shortcode: "DEF456", title: "Writer", telecommuting: true, url: "https://apply.workable.com/acme/j/DEF456/" }] };
    const jobs = await workable({ provider: "workable", board: "acme" }, saved({ "https://apply.workable.com/api/v1/widget/accounts/acme?details=true": feed }));
    expect(jobs[0]).toMatchObject({ sourceJobId: "ABC123", companyName: "Acme Studio", countryCode: "PT", remote: false });
    expect(jobs[1].remote).toBe(true);
  });
});

describe("Recruitee reader", () => {
  it("reads published offers only", async () => {
    const feed = { offers: [
      { id: 11, title: "Sales Rep", status: "published", company_name: "Acme BV", location: "Amsterdam, Netherlands", country_code: "NL", remote: false, description: "<p>Sell.</p>", requirements: "<p>English</p>", careers_url: "https://acme.recruitee.com/o/sales-rep", salary: { min: 40000, max: 50000, currency: "EUR", period: "year" } },
      { id: 12, title: "Draft role", status: "draft", careers_url: "https://acme.recruitee.com/o/draft" },
    ] };
    const jobs = await recruitee({ provider: "recruitee", board: "acme" }, saved({ "https://acme.recruitee.com/api/offers/": feed }));
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ sourceJobId: "11", companyName: "Acme BV", countryCode: "NL", salaryMin: 40000, currency: "EUR" });
    expect(jobs[0].description).toContain("English");
  });
});

describe("aggregator readers", () => {
  it("Remote OK: skips the legal notice, links to Remote OK, never shows full", async () => {
    const feed = [{ legal: "API terms: link back and credit Remote OK" }, { id: "99", position: "Rust Developer", company: "Foo", description: "<p>Rust.</p>", location: "Worldwide", url: "https://remoteok.com/remote-jobs/99", apply_url: "https://foo.com/apply", salary_min: 80000, salary_max: 100000 }];
    const jobs = await remoteok({ provider: "remoteok", board: "feed" }, saved({ "https://remoteok.com/api": feed }));
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ sourceJobId: "99", remote: true, applyUrl: "https://remoteok.com/remote-jobs/99", currency: "USD" });
    expect(normalizeJob(jobs[0], PROVIDERS.remoteok.policy)!.display).toBe("excerpt");
  });
  it("Jobicy", async () => {
    const feed = { jobs: [{ id: 5, url: "https://jobicy.com/jobs/5-writer", jobTitle: "Writer", companyName: "Bar", jobGeo: "USA", jobExcerpt: "Write.", jobDescription: "<p>Write a lot.</p>", salaryMin: 4000, salaryMax: 5000, salaryCurrency: "USD", salaryPeriod: "monthly" }] };
    const jobs = await jobicy({ provider: "jobicy", board: "feed" }, saved({ "https://jobicy.com/api/v2/remote-jobs?count=100": feed }));
    expect(jobs[0]).toMatchObject({ sourceJobId: "5", countryCode: "US", salaryMin: 48000, salaryMax: 60000, applyUrl: "https://jobicy.com/jobs/5-writer" });
  });
  it("Arbeitnow: follows next pages on its own host only, and stops at the page limit", async () => {
    const p1 = { data: [{ slug: "a-1", company_name: "A", title: "Dev", description: "<p>x</p>", remote: false, url: "https://www.arbeitnow.com/jobs/a-1", location: "Berlin, Germany" }], links: { next: "https://www.arbeitnow.com/api/job-board-api?page=2" } };
    const p2 = { data: [{ slug: "b-2", company_name: "B", title: "Ops", description: "", remote: true, url: "https://www.arbeitnow.com/jobs/b-2", location: "Remote" }], links: { next: "https://evil.example/steal" } };
    const get = saved({ "https://www.arbeitnow.com/api/job-board-api": p1, "https://www.arbeitnow.com/api/job-board-api?page=2": p2 });
    const jobs = await arbeitnow({ provider: "arbeitnow", board: "feed" }, get);
    expect(jobs.map((j) => j.sourceJobId)).toEqual(["a-1", "b-2"]);
    expect(jobs[0].countryCode).toBe("DE");
    expect(get.calls).not.toContain("https://evil.example/steal");
  });
  it("credits are set for the three sources that require one", () => {
    for (const id of ["remoteok", "jobicy", "arbeitnow"]) {
      expect(sourceCredit(`${id}:feed`).url).toMatch(/^https:\/\//);
      expect(PROVIDERS[id].policy).toBe("excerpt");
    }
    expect(sourceCredit("greenhouse:acme")).toEqual({ label: "Greenhouse", url: null });
    expect(providerOf("nobody:x")).toBeNull();
    expect(sourceKey({ provider: "lever", board: "acme" })).toBe("lever:acme");
  });
});

describe("USAJOBS reader", () => {
  const feed = { SearchResult: { SearchResultItems: [{ MatchedObjectId: "7000001", MatchedObjectDescriptor: { PositionTitle: "IT Specialist", OrganizationName: "Department of Energy", PositionURI: "https://www.usajobs.gov/job/7000001", ApplyURI: ["https://www.usajobs.gov/job/7000001"], PositionLocation: [{ LocationName: "Washington, DC" }], PositionRemuneration: [{ MinimumRange: "90000", MaximumRange: "120000", RateIntervalCode: "Per Year" }], QualificationSummary: "Experience with networks", UserArea: { Details: { JobSummary: "Support IT." } } } }] } };
  const url = "https://data.usajobs.gov/api/search?ResultsPerPage=500&Page=1&WhoMayApply=public&SortField=opendate&SortDirection=desc";
  it("needs the key and email, and sends them as headers", async () => {
    vi.stubEnv("USAJOBS_API_KEY", "");
    await expect(usajobs({ provider: "usajobs", board: "feed" }, saved({}))).rejects.toThrow(/not set/);
    expect(PROVIDERS.usajobs.enabled()).toBe(false);
    vi.stubEnv("USAJOBS_API_KEY", "k");
    vi.stubEnv("USAJOBS_EMAIL", "me@example.com");
    expect(PROVIDERS.usajobs.enabled()).toBe(true);
    let sent: Record<string, string> | undefined;
    const get: JsonGetter = async (u, init) => {
      expect(u).toBe(url);
      sent = init?.headers;
      return feed;
    };
    const jobs = await usajobs({ provider: "usajobs", board: "feed" }, get);
    expect(sent).toMatchObject({ "Authorization-Key": "k", "User-Agent": "me@example.com", Host: "data.usajobs.gov" });
    expect(jobs[0]).toMatchObject({ sourceJobId: "7000001", companyName: "Department of Energy", countryCode: "US", salaryMin: 90000, salaryMax: 120000, currency: "USD" });
    vi.unstubAllEnvs();
  });
});

describe("a reader's output goes through ingestion", () => {
  it("saves Greenhouse jobs and a second run changes nothing", async () => {
    const source = `greenhouse:t${Date.now()}`;
    created.push(source);
    const get = saved({
      [`https://boards-api.greenhouse.io/v1/boards/${source.split(":")[1]}/jobs?content=true`]: {
        jobs: [{ id: 1, title: "Analyst", location: { name: "Pune, India" }, absolute_url: "https://boards.greenhouse.io/x/jobs/1", content: "&lt;p&gt;SQL and Excel&lt;/p&gt;" }],
      },
    });
    const run = () => ingestFeed({ source, policy: "full", fetchJobs: () => greenhouse({ provider: "greenhouse", board: source.split(":")[1], company: "T" }, get) });
    const a = await run();
    expect([a.inserted, a.updated]).toEqual([1, 0]);
    const b = await run();
    expect([b.inserted, b.updated, b.removed]).toEqual([0, 1, 0]);
    const row = (await pool.query("SELECT country_code, description_text FROM jobs WHERE source = $1", [source])).rows[0];
    expect(row).toEqual({ country_code: "IN", description_text: "SQL and Excel" });
  });

  it("keeps an earlier description when a later run could not fetch one", async () => {
    const source = `smartrecruiters:t${Date.now()}`;
    created.push(source);
    const base = { sourceJobId: "1", companyName: "Acme", title: "Accountant", applyUrl: "https://jobs.smartrecruiters.com/acme/1" };
    await ingestFeed({ source, policy: "full", fetchJobs: async () => [{ ...base, description: "Do the books with Excel." }] });
    await ingestFeed({ source, policy: "full", fetchJobs: async () => [{ ...base, description: null }] });
    const row = (await pool.query("SELECT description_text, skill_tokens FROM jobs WHERE source = $1", [source])).rows[0];
    expect(row.description_text).toBe("Do the books with Excel.");
    expect(row.skill_tokens.length).toBeGreaterThan(0);
  });
});
