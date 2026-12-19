import { describe, it, expect, afterAll, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import pool from "@/lib/db";
import { ingestFeed } from "@/lib/jobs/ingest";
import type { RawJob } from "@/lib/jobs/types";

vi.mock("@/components/PublicNav", () => ({ PublicNav: () => null }));
vi.mock("@/components/Footer", () => ({ Footer: () => null }));
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "loading" }), getProviders: async () => ({}), signIn: async () => undefined }));

const sources: string[] = [];
const newSource = (p = "greenhouse") => {
  const s = `${p}:t${randomUUID().slice(0, 8)}`;
  sources.push(s);
  return s;
};
afterAll(async () => {
  await pool.query("DELETE FROM jobs WHERE source = ANY($1)", [sources]);
  await pool.query("DELETE FROM job_source_runs WHERE source = ANY($1)", [sources]);
  await pool.end();
});

const word = () => `zq${randomUUID().replace(/-/g, "").slice(0, 10)}`;
const now = new Date();
const job = (n: number, over: Partial<RawJob> = {}): RawJob => ({
  sourceJobId: `j${n}`, companyName: "Acme", title: `Analyst ${n}`, locationText: "Pune, India",
  applyUrl: `https://example.com/apply/${n}`, description: "<p>Build dashboards.</p><ul><li>SQL</li><li>Excel</li></ul>", ...over,
});
async function load(source: string, jobs: RawJob[], policy: "full" | "excerpt" = "full", at = now) {
  await ingestFeed({ source, policy, fetchJobs: async () => jobs, now: at });
}
const slugOf = async (source: string, id: string) =>
  (await pool.query("SELECT slug FROM jobs WHERE source = $1 AND source_job_id = $2", [source, id])).rows[0].slug as string;
const render = async (slug: string) => {
  const { default: Page } = await import("@/app/jobs/[slug]/page");
  return renderToStaticMarkup(await Page({ params: Promise.resolve({ slug }) }));
};
const meta = async (slug: string) => {
  const { generateMetadata } = await import("@/app/jobs/[slug]/page");
  return generateMetadata({ params: Promise.resolve({ slug }) });
};

describe("/jobs/[slug]", () => {
  it("shows the job, its source and the apply link", async () => {
    const w = word();
    const source = newSource();
    await load(source, [job(1, { title: `${w} Engineer`, companyName: "Pixel Co" })]);
    const html = await render(await slugOf(source, "j1"));
    expect(html).toContain(`${w} Engineer`);
    expect(html).toContain("Pixel Co");
    expect(html).toContain("Source: Greenhouse");
    expect(html).toContain('href="https://example.com/apply/1"');
    expect(html).toContain("Apply on Greenhouse");
    expect(html).toContain("<li>SQL</li>");
    expect(html).not.toContain("short excerpt of this job");
  });

  it("an excerpt-only job is labelled as an excerpt and links to the source for the rest", async () => {
    const source = newSource("remoteok");
    await load(source, [job(1, { description: "A".repeat(2000) })], "excerpt");
    const html = await render(await slugOf(source, "j1"));
    expect(html).toContain("Lettr shows a short excerpt of this job. The full description is on Remote OK.");
    expect(html).toContain("Read the full job on Remote OK");
    expect(html).toContain("https://remoteok.com");
    expect(html).not.toContain("A".repeat(700));
  });

  it("an excerpt job whose description is gone says so once, and not that it shows an excerpt", async () => {
    const source = newSource("remoteok");
    await load(source, [job(1, { description: "A".repeat(2000) })], "excerpt");
    const slug = await slugOf(source, "j1");
    await pool.query("UPDATE jobs SET description_text = NULL WHERE slug = $1", [slug]);
    const html = await render(slug);
    expect(html).toContain("The source did not send a description");
    expect(html).not.toContain("short excerpt of this job");
  });

  it("shows the scam warning only on a job an admin marked, with a report link, and not on others", async () => {
    const source = newSource();
    await load(source, [job(1), job(2)]);
    const [a, b] = [await slugOf(source, "j1"), await slugOf(source, "j2")];
    await pool.query("UPDATE jobs SET scam_warning_at = now() WHERE slug = $1", [a]);
    const marked = await render(a);
    expect(marked).toContain("Be careful with this job.");
    expect(marked).toContain("Never pay a fee to apply. Be careful if you are asked to move to WhatsApp or Telegram.");
    expect(marked).not.toContain("Real employers do not");
    expect(marked).toContain(`href="/jobs/${a}?action=report"`);
    expect(await render(b)).not.toContain("Be careful with this job.");
  });

  it("never turns description text into markup", async () => {
    const source = newSource();
    await load(source, [job(1, { description: "&lt;p&gt;Hello &lt;img src=x onerror=alert(1)&gt;&lt;/p&gt; <script>alert(1)</script>" })]);
    const html = await render(await slugOf(source, "j1"));
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
  });

  it("an expired or removed job shows the closed page, with similar open jobs, and is noindex", async () => {
    const w = word();
    const source = newSource();
    await load(source, [job(1, { title: `${w} Planner` }), job(2, { title: `Senior ${w} Planner` }), job(3, { title: `${w} Planner Lead` })]);
    await pool.query("UPDATE jobs SET status = 'removed' WHERE source = $1 AND source_job_id = 'j1'", [source]);
    await pool.query("UPDATE jobs SET expires_at = $2 WHERE source = $1 AND source_job_id = 'j3'", [source, new Date(now.getTime() - 1000)]);
    const s1 = await slugOf(source, "j1");
    const html = await render(s1);
    expect(html).toContain("Job closed");
    expect(html).toContain(`Senior ${w} Planner`);
    expect(html).not.toContain("Apply on");
    expect(html).not.toContain(`${w} Planner Lead`); // expired jobs are not "similar"
    expect((await meta(s1)).robots).toMatchObject({ index: false });
    const html3 = await render(await slugOf(source, "j3"));
    expect(html3).toContain("Job closed");
  });

  it("a hidden or unknown job is a 404", async () => {
    const source = newSource();
    await load(source, [job(1)]);
    await pool.query("UPDATE jobs SET status = 'hidden' WHERE source = $1", [source]);
    await expect(render(await slugOf(source, "j1"))).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK|NEXT_NOT_FOUND/);
    await expect(render("no-such-job-0000000000")).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK|NEXT_NOT_FOUND/);
    expect((await meta("no-such-job-0000000000")).robots).toMatchObject({ index: false });
  });

  it("indexes an open job, and points a later copy at the earliest", async () => {
    const w = word();
    const a = newSource();
    const b = newSource("lever");
    const same = { title: `${w} Analyst`, companyName: "Dup Co", locationText: "Pune, India" };
    await load(a, [job(1, same)], "full", new Date(now.getTime() - 3600_000));
    await load(b, [job(1, same)], "full", now);
    const first = await slugOf(a, "j1");
    const second = await slugOf(b, "j1");
    const m1 = await meta(first);
    expect(m1.robots).toBeUndefined();
    expect(m1.alternates?.canonical).toBe(`/jobs/${first}`);
    const m2 = await meta(second);
    expect(m2.alternates?.canonical).toBe(`/jobs/${first}`);
    expect(m2.robots).toMatchObject({ index: false });
  });

  it("is built on first visit and kept for an hour, and never reads who is signed in", async () => {
    const mod = await import("@/app/jobs/[slug]/page");
    expect(mod.revalidate).toBe(3600);
    expect(mod.dynamicParams).toBe(true);
    expect(await mod.generateStaticParams()).toEqual([]);
    const src = readFileSync("app/jobs/[slug]/page.tsx", "utf8");
    expect(src).not.toMatch(/@\/lib\/auth|next\/headers|cookies\(|searchParams/);
  });
});

describe("job sitemap and robots", () => {
  it("lists open jobs once each, not hidden, expired or later copies", async () => {
    const w = word();
    const a = newSource();
    const b = newSource("lever");
    await load(a, [job(1, { title: `${w} Open` }), job(2, { title: `${w} Hidden` }), job(3, { title: `${w} Old` }), job(4, { title: `${w} Twin`, companyName: "Twin Co" })], "full", new Date(now.getTime() - 3600_000));
    await load(b, [job(4, { title: `${w} Twin`, companyName: "Twin Co" })]);
    await pool.query("UPDATE jobs SET status = 'hidden' WHERE source = $1 AND source_job_id = 'j2'", [a]);
    await pool.query("UPDATE jobs SET expires_at = $2 WHERE source = $1 AND source_job_id = 'j3'", [a, new Date(now.getTime() - 1000)]);
    const { default: sitemap, generateSitemaps } = await import("@/app/jobs/sitemap");
    expect((await generateSitemaps()).map((x) => x.id)).toEqual([0, 1, 2, 3]);
    const urls = (await sitemap({ id: Promise.resolve("0") })).map((e) => e.url);
    const has = async (s: string) => urls.some((u) => u.endsWith(`/jobs/${s}`));
    expect(await has(await slugOf(a, "j1"))).toBe(true);
    expect(await has(await slugOf(a, "j2"))).toBe(false);
    expect(await has(await slugOf(a, "j3"))).toBe(false);
    expect(await has(await slugOf(a, "j4"))).toBe(true);
    expect(await has(await slugOf(b, "j4"))).toBe(false);
    expect(urls.every((u) => /^https?:\/\/[^/]+\/jobs\/[a-z0-9-]+$/.test(u))).toBe(true);
  });

  it("a file past the data is empty, and a bad id gives nothing", async () => {
    const { default: sitemap } = await import("@/app/jobs/sitemap");
    expect(await sitemap({ id: Promise.resolve("3") })).toEqual([]);
    expect(await sitemap({ id: Promise.resolve("abc") })).toEqual([]);
    expect(await sitemap({ id: Promise.resolve("9") })).toEqual([]);
  });

  it("a database that is down fails the file at run time but not the build", async () => {
    vi.resetModules();
    vi.doMock("@/lib/jobs-search", () => ({ sitemapSlugs: async () => { throw new Error("db down"); } }));
    const { default: sitemap } = await import("@/app/jobs/sitemap");
    vi.stubEnv("NEXT_PHASE", "phase-production-build");
    expect(await sitemap({ id: Promise.resolve("0") })).toEqual([]);
    vi.stubEnv("NEXT_PHASE", "phase-production-server");
    await expect(sitemap({ id: Promise.resolve("0") })).rejects.toThrow("db down");
    vi.unstubAllEnvs();
    vi.doUnmock("@/lib/jobs-search");
    vi.resetModules();
  });

  it("robots lists the job sitemap files and keeps alerts and tailor pages out", async () => {
    const { default: robots } = await import("@/app/robots");
    const r = robots();
    const maps = [r.sitemap].flat();
    expect(maps.some((m) => m?.endsWith("/sitemap.xml") && !m.includes("/jobs/"))).toBe(true);
    expect(maps.filter((m) => m?.includes("/jobs/sitemap/"))).toHaveLength(4);
    const rule = [r.rules].flat()[0];
    expect([rule.disallow].flat()).toEqual(expect.arrayContaining(["/jobs/alerts", "/jobs/*/tailor"]));
    expect([rule.disallow].flat()).not.toContain("/jobs");
    expect([rule.disallow].flat()).not.toContain("/p");
  });
});

describe("/jobs/[slug] layout", () => {
  it("shows company, place, work mode and salary in one line, and similar jobs in a side column", async () => {
    const w = word();
    const source = newSource();
    await load(source, [
      job(1, { title: `${w} Analyst`, companyName: "Pixel Co", locationText: "Pune, India", salaryMin: 600000, salaryMax: 900000, currency: "INR" }),
      job(2, { title: `${w} Analyst Two`, companyName: "Globex" }),
    ]);
    const html = await render(await slugOf(source, "j1"));
    expect(html).toContain("Pixel Co · Pune, India");
    expect(html).toContain("₹6–9 LPA");
    expect(html).toContain('aria-label="Similar jobs"');
    expect(html).toContain("Globex");
    // The card for the signed-in member is filled in by the browser, never by the cached page.
    expect(html).not.toContain("Your match");
  });
});
