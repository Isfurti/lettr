import { describe, it, expect, afterAll, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { randomUUID } from "node:crypto";
import pool from "@/lib/db";
import { ingestFeed } from "@/lib/jobs/ingest";
import { PAGE_SIZE, filtersToQuery, parseFilters, searchJobs } from "@/lib/jobs-search";
import type { RawJob } from "@/lib/jobs/types";

vi.mock("@/components/PublicNav", () => ({ PublicNav: () => null }));
vi.mock("@/components/Footer", () => ({ Footer: () => null }));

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
  it("puts the job titles, company and source in the server-rendered markup", async () => {
    const w = word();
    const source = newSource("remoteok");
    await load(source, [job(1, { title: `${w} Designer`, companyName: "Pixel Co" })]);
    const { default: Page } = await import("@/app/jobs/page");
    const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ q: w }) }));
    expect(html).toContain(`${w} Designer`);
    expect(html).toContain("Pixel Co");
    expect(html).toContain("Source: Remote OK");
    expect(html).toContain("https://remoteok.com");
    expect(html).toMatch(/href="\/jobs\/[^"]+"/);
  });

  it("says so when nothing matches, and offers a way back", async () => {
    const { default: Page } = await import("@/app/jobs/page");
    const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ q: word() }) }));
    expect(html).toContain("No jobs match that search.");
    expect(html).toContain("Clear all filters");
  });

  it("indexes plain /jobs and marks a keyword search noindex", async () => {
    const { generateMetadata } = await import("@/app/jobs/page");
    const plain = await generateMetadata({ searchParams: Promise.resolve({}) });
    expect(plain.robots).toBeUndefined();
    expect(plain.alternates?.canonical).toBe("/jobs");
    const kw = await generateMetadata({ searchParams: Promise.resolve({ q: "sql" }) });
    expect(kw.robots).toMatchObject({ index: false });
    const place = await generateMetadata({ searchParams: Promise.resolve({ place: "Pune" }) });
    expect(place.robots).toBeUndefined();
  });
});
