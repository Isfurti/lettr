import { describe, it, expect, afterAll, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import pool from "@/lib/db";
import Home, { metadata } from "@/app/page";

vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "unauthenticated" }), signOut: vi.fn() }));
vi.mock("next/navigation", async (orig) => ({
  ...(await orig<typeof import("next/navigation")>()),
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

const jobs: string[] = [];
afterAll(async () => {
  await pool.query("DELETE FROM jobs WHERE id = ANY($1)", [jobs]);
});

async function listedJob(title: string) {
  const id = randomUUID();
  jobs.push(id);
  await pool.query(
    `INSERT INTO jobs (id, source, source_job_id, company_name, title, apply_url, slug, location_text, country_code, remote, description_text, status, expires_at)
     VALUES ($1,'greenhouse:hp',$1,'Home Co',$2,'https://boards.example.com/hp',$3,'Pune','IN',false,'x','active', now() + interval '30 days')`,
    [id, title, `hp-${id.replace(/-/g, "").slice(0, 12)}`],
  );
}

describe("public home page job feed", () => {
  it("opens with the tagline and the jobs, then the three steps, and has none of the old resume sections", async () => {
    await listedJob("Home Feed Analyst");
    const html = renderToStaticMarkup(await Home());
    const hero = html.indexOf("From Lettr to your offer letter.");
    const jobsBand = html.indexOf("Jobs hiring this week");
    const steps = html.indexOf("Find jobs that fit");
    expect(hero).toBeGreaterThan(-1);
    expect(jobsBand).toBeGreaterThan(hero);
    expect(steps).toBeGreaterThan(jobsBand);
    // The old resume page is gone: no demo, before/after, template gallery, pricing, reviews, FAQ or resume call to action.
    for (const old of ["Tap a note. Watch it get better.", "Same person. Same job.", "Pick a template.", "Start free. Upgrade when", "Real feedback, unedited.", "Good to know.", "Your next job starts with one good page."]) {
      expect(html).not.toContain(old);
    }
    // The old resume hero is gone from the top.
    expect(html).not.toContain("to skip.");
    expect(html).toContain('action="/jobs"');
    expect(html).toContain('href="/signup"');
    expect(html).toContain('name="q"');
    expect(html).toContain('name="place"');
    expect(html).toContain('href="/login"');
    // Resume links stay near the top, and the three steps sit under their own (screen-reader) heading.
    expect(html).toContain('href="/resume-checker"');
    expect(html).toContain("Tailor your resume");
    expect(html).toContain('<h2 id="how-h" class="sr-only">How Lettr works</h2>');
    // The page title and description (what search engines read) keep their resume wording.
    expect(String(metadata.title)).toMatch(/Resume & CV Builder/);
    expect(String(metadata.description)).toMatch(/resume builder/i);
    expect(html.match(/<h1/g)).toHaveLength(1);
  });

  it("shows the real jobs with a link to each, crediting the source, and a link to the full jobs list", async () => {
    await listedJob("Home Feed Engineer");
    const html = renderToStaticMarkup(await Home());
    expect(html).toContain("Home Feed Engineer");
    expect(html).toMatch(/href="\/jobs\/hp-[a-z0-9]+"/);
    expect(html).toMatch(/via <a href="https:\/\/[^"]+"[^>]*rel="nofollow noopener noreferrer"[^>]*>Greenhouse<\/a>/);
    expect(html).toContain('href="/jobs"');
    expect(html).toMatch(/>\s*See all jobs\s*<\/a>/);
  });
});
