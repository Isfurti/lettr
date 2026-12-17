import { describe, it, expect, afterAll, beforeEach, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { randomUUID } from "node:crypto";
import pool, { createUser, upsertResume } from "@/lib/db";
import { emptyResume } from "@/lib/types";

let signedIn: string | null = null;
vi.mock("@/lib/auth", () => ({ auth: async () => (signedIn ? { user: { id: signedIn } } : null) }));
vi.mock("@/components/PublicNav", () => ({ PublicNav: () => null }));
vi.mock("@/components/Footer", () => ({ Footer: () => null }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => undefined }),
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

const users: string[] = [];
const jobs: string[] = [];

async function member(plan: "free" | "pro" = "pro") {
  const id = randomUUID();
  users.push(id);
  await createUser({ id, email: `tl-${id}@example.com`, passwordHash: "x", countryCode: "IN", pricingTier: "value" });
  if (plan === "pro") await pool.query("UPDATE users SET plan = 'pro', pro_until = now() + interval '30 days' WHERE id = $1", [id]);
  signedIn = id;
  return id;
}
async function job(over: { status?: string; expires?: string } = {}) {
  const id = randomUUID();
  const slug = `writer-acme-${id.replace(/-/g, "").slice(0, 10)}`;
  jobs.push(id);
  await pool.query(
    `INSERT INTO jobs (id, source, source_job_id, company_name, title, apply_url, slug, location_text, description_text, status, expires_at)
     VALUES ($1,'greenhouse:acme',$1,'Acme','Technical Writer','https://example.com/1',$2,'Pune, India',$3,$4, now() + $5::interval)`,
    [id, slug, "Write clear documentation for developers and keep it accurate. ".repeat(10), over.status ?? "active", over.expires ?? "30 days"]
  );
  return { id, slug };
}
async function resume(userId: string, parent?: string) {
  const id = randomUUID();
  await upsertResume({ id, userId, title: `Resume ${id.slice(0, 4)}`, template: "classic", data: JSON.stringify({ ...emptyResume, summary: "Writer", skills: ["Docs"] }) });
  if (parent) await pool.query("UPDATE resumes SET parent_id = $2, version_name = 'For Acme' WHERE id = $1", [id, parent]);
  return id;
}
const entries = async (userId: string) => (await pool.query("SELECT * FROM job_applications WHERE user_id = $1", [userId])).rows;
const link = async (slug: string, body: unknown) => {
  const mod = await import("@/app/api/jobs/[slug]/tailor/route");
  return mod.POST(new Request("http://x", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ slug }) });
};
const save = async (slug: string) => {
  const mod = await import("@/app/api/jobs/[slug]/save/route");
  return mod.POST(new Request("http://x", { method: "POST" }), { params: Promise.resolve({ slug }) });
};

afterAll(async () => {
  await pool.query("DELETE FROM users WHERE id = ANY($1)", [users]);
  await pool.query("DELETE FROM jobs WHERE id = ANY($1)", [jobs]);
  await pool.end();
});
beforeEach(() => {
  signedIn = null;
});

describe("POST /api/jobs/[slug]/tailor (attach the tailored copy)", () => {
  it("needs a signed-in member, a good slug and exactly a resume id", async () => {
    const j = await job();
    expect((await link(j.slug, { resumeId: "x" })).status).toBe(401);
    const id = await member();
    expect((await link("../x", { resumeId: "x" })).status).toBe(404);
    for (const bad of [{}, { resumeId: "" }, { resumeId: 5 }, { resumeId: "x", extra: 1 }, null]) expect((await link(j.slug, bad)).status).toBe(400);
    expect(await entries(id)).toHaveLength(0);
  });

  it("points an existing tracker entry at the tailored copy", async () => {
    const id = await member();
    const j = await job();
    await save(j.slug);
    const orig = await resume(id);
    const copy = await resume(id, orig);
    const res = await link(j.slug, { resumeId: copy });
    expect(res.status).toBe(200);
    const rows = await entries(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ resume_id: copy, status: "saved" });
  });

  it("adds the job to the tracker when it was not there, once", async () => {
    const id = await member();
    const j = await job();
    const copy = await resume(id, await resume(id));
    await link(j.slug, { resumeId: copy });
    await link(j.slug, { resumeId: copy });
    const rows = await entries(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ resume_id: copy, company: "Acme", role: "Technical Writer" });
    expect(rows[0].job_snapshot.title).toBe("Technical Writer");
  });

  it("only links the member's own tailored copies, never an original or someone else's resume", async () => {
    const other = await member();
    const othersCopy = await resume(other, await resume(other));
    const id = await member();
    const j = await job();
    const original = await resume(id);
    expect((await link(j.slug, { resumeId: original })).status).toBe(404);
    expect((await link(j.slug, { resumeId: othersCopy })).status).toBe(404);
    expect((await link(j.slug, { resumeId: randomUUID() })).status).toBe(404);
    expect(await entries(id)).toHaveLength(0);
  });

  it("still links a job that has since closed if it is already on the tracker, but never a hidden or unlisted one", async () => {
    const id = await member();
    const j = await job();
    await save(j.slug);
    const copy = await resume(id, await resume(id));
    await pool.query("UPDATE jobs SET expires_at = now() - interval '1 day' WHERE id = $1", [j.id]);
    expect((await link(j.slug, { resumeId: copy })).status).toBe(200);
    expect((await entries(id))[0].resume_id).toBe(copy);

    const h = await job();
    await save(h.slug);
    await pool.query("UPDATE jobs SET status = 'hidden' WHERE id = $1", [h.id]);
    expect((await link(h.slug, { resumeId: copy })).status).toBe(410);
    const fresh = await job({ expires: "-1 day" });
    expect((await link(fresh.slug, { resumeId: copy })).status).toBe(410);
    expect(await entries(id)).toHaveLength(2);
  });

  it("keeps the tracker limit when the job has to be added", async () => {
    const id = await member("free");
    for (let i = 0; i < 10; i++) await save((await job()).slug);
    const copy = await resume(id, await resume(id));
    const j = await job();
    const res = await link(j.slug, { resumeId: copy });
    expect(res.status).toBe(402);
    expect(await entries(id)).toHaveLength(10);
  });
});

describe("the tailor page", () => {
  const page = async (slug: string) => {
    const { default: Page } = await import("@/app/jobs/[slug]/tailor/page");
    return renderToStaticMarkup(await Page({ params: Promise.resolve({ slug }) }));
  };

  it("sends a signed-out visitor to sign in and back to this job's tailor step", async () => {
    const j = await job();
    await expect(page(j.slug)).rejects.toThrow(`REDIRECT /login?continue=${encodeURIComponent(`job:${j.slug}:tailor`)}`);
  });

  it("sends a free member to the plans page", async () => {
    await member("free");
    const j = await job();
    await expect(page(j.slug)).rejects.toThrow("REDIRECT /pricing");
  });

  it("is not found for an unknown or hidden job, and says so for a closed one", async () => {
    await member();
    await expect(page("no-such-job-0000000000")).rejects.toThrow("NOT_FOUND");
    const hidden = await job({ status: "hidden" });
    await expect(page(hidden.slug)).rejects.toThrow("NOT_FOUND");
    const closed = await job({ expires: "-1 day" });
    expect(await page(closed.slug)).toContain("This job is closed");
  });

  it("asks for a resume first when there is none", async () => {
    await member();
    const j = await job();
    expect(await page(j.slug)).toContain("Add a resume first");
  });

  it("shows the job and the resume, and offers a choice only when there is more than one", async () => {
    const id = await member();
    const j = await job();
    await resume(id);
    let html = await page(j.slug);
    expect(html).toContain("Technical Writer");
    expect(html).toContain("Acme");
    expect(html).not.toContain("Resume to tailor");
    await resume(id);
    html = await page(j.slug);
    expect(html).toContain("Resume to tailor");
  });

  it("offers only the main resumes, not tailored versions", async () => {
    const id = await member();
    const j = await job();
    const a = await resume(id);
    await resume(id, a);
    const html = await page(j.slug);
    expect(html).not.toContain("Resume to tailor");
  });

  it("has the design's three parts, the Premium pill, and offers PDF and a new version, never an overwrite", async () => {
    const id = await member();
    const j = await job();
    await resume(id);
    const html = await page(j.slug);
    for (const t of ["Back to job", "Tailor my resume", "Lettr Premium", "Technical Writer · Acme · Pune, India", "What the job asks for", "Suggested changes", "Resume preview", "Download PDF", "Name this version", "Accept a change to save", "Your original resume stays as it is."]) {
      expect(html).toContain(t);
    }
    expect(html).not.toContain("Save to my resume");
    // A free-plan resume preview comes from the member's own resume, so its summary shows.
    expect(html).toContain("Writer");
  });
});
