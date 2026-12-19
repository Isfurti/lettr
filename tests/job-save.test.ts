import { describe, it, expect, afterAll, beforeEach, vi } from "vitest";
import { randomUUID } from "node:crypto";
import pool, { createUser, deleteUserAccount } from "@/lib/db";

let signedIn: string | null = null;
vi.mock("@/lib/auth", () => ({ auth: async () => (signedIn ? { user: { id: signedIn } } : null) }));

const users: string[] = [];
const jobs: string[] = [];

async function member(plan: "free" | "pro" = "free") {
  const id = randomUUID();
  users.push(id);
  await createUser({ id, email: `save-${id}@example.com`, passwordHash: "x", countryCode: "IN", pricingTier: "value" });
  // Created now, so on the current free plan, not the older one.
  if (plan === "pro") await pool.query("UPDATE users SET plan = 'pro', pro_until = now() + interval '30 days' WHERE id = $1", [id]);
  signedIn = id;
  return id;
}

async function job(over: { status?: string; expires?: string; description?: string; location?: string | null; remote?: boolean } = {}) {
  const id = randomUUID();
  const slug = `analyst-acme-${id.replace(/-/g, "").slice(0, 10)}`;
  jobs.push(id);
  await pool.query(
    `INSERT INTO jobs (id, source, source_job_id, company_name, title, apply_url, slug, location_text, remote, description_text, status, expires_at)
     VALUES ($1,'greenhouse:acme',$2,'Acme','Data Analyst','https://boards.example.com/acme/1',$3,$4,$5,$6,$7, now() + $8::interval)`,
    [id, id, slug, over.location === undefined ? "Austin, TX" : over.location, over.remote ?? false, over.description ?? "Build dashboards.", over.status ?? "active", over.expires ?? "30 days"]
  );
  return { id, slug };
}

const call = async (method: "GET" | "POST", slug: string) => {
  const mod = await import("@/app/api/jobs/[slug]/save/route");
  const req = new Request(`http://x/api/jobs/${slug}/save`, { method });
  return mod[method](req, { params: Promise.resolve({ slug }) });
};
const rows = async (userId: string) => (await pool.query("SELECT * FROM job_applications WHERE user_id = $1", [userId])).rows;

afterAll(async () => {
  await pool.query("DELETE FROM users WHERE id = ANY($1)", [users]);
  await pool.query("DELETE FROM jobs WHERE id = ANY($1)", [jobs]);
  await pool.end();
});
beforeEach(() => {
  signedIn = null;
});

describe("POST /api/jobs/[slug]/save", () => {
  it("needs a signed-in member and a well-formed slug", async () => {
    const j = await job();
    expect((await call("POST", j.slug)).status).toBe(401);
    expect((await call("GET", j.slug)).status).toBe(401);
    await member();
    for (const bad of ["../admin", "UPPER", "a_b", "a--b", "x".repeat(161)]) expect((await call("POST", bad)).status, bad).toBe(404);
  });

  it("saves the job as Saved with a copy of its details", async () => {
    const id = await member();
    const j = await job({ description: "é".repeat(700) });
    const res = await call("POST", j.slug);
    expect(res.status).toBe(201);
    const [row] = await rows(id);
    expect(row).toMatchObject({ company: "Acme", role: "Data Analyst", url: "https://boards.example.com/acme/1", location: "Austin, TX", status: "saved", job_id: j.id });
    expect(row.job_snapshot).toEqual({
      title: "Data Analyst",
      company: "Acme",
      location: "Austin, TX",
      applyUrl: "https://boards.example.com/acme/1",
      excerpt: "é".repeat(600),
    });
  });

  it("calls a remote job with no place Remote", async () => {
    const id = await member();
    const j = await job({ location: null, remote: true });
    await call("POST", j.slug);
    expect((await rows(id))[0].location).toBe("Remote");
  });

  it("never saves the same job twice, and says so", async () => {
    const id = await member();
    const j = await job();
    expect(await (await call("POST", j.slug)).json()).toMatchObject({ ok: true, already: false });
    const again = await call("POST", j.slug);
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ ok: true, already: true });
    expect(await rows(id)).toHaveLength(1);
    expect(await (await call("GET", j.slug)).json()).toEqual({ saved: true });
  });

  it("keeps the same job separate for two members", async () => {
    const j = await job();
    const a = await member();
    await call("POST", j.slug);
    const b = await member();
    expect((await call("POST", j.slug)).status).toBe(201);
    expect(await rows(a)).toHaveLength(1);
    expect(await rows(b)).toHaveLength(1);
  });

  it("stops a free member at 10 jobs, but a job already saved never counts against them", async () => {
    const id = await member();
    const all = [];
    for (let i = 0; i < 11; i++) all.push(await job());
    for (let i = 0; i < 10; i++) expect((await call("POST", all[i].slug)).status).toBe(201);
    const blocked = await call("POST", all[10].slug);
    expect(blocked.status).toBe(402);
    expect(await blocked.json()).toMatchObject({ upgradeRequired: true, error: expect.stringMatching(/up to 10 jobs/) });
    expect((await call("POST", all[0].slug)).status).toBe(200); // already there, not a new one
    expect(await rows(id)).toHaveLength(10);
  });

  it("lets Pro go past 10", async () => {
    const id = await member("pro");
    for (let i = 0; i < 12; i++) expect((await call("POST", (await job()).slug)).status).toBe(201);
    expect(await rows(id)).toHaveLength(12);
  });

  it("cannot be pushed past the limit by saves arriving at the same moment", async () => {
    const id = await member();
    const many = await Promise.all(Array.from({ length: 16 }, () => job()));
    const out = await Promise.all(many.map((j) => call("POST", j.slug)));
    expect(out.filter((r) => r.status === 201)).toHaveLength(10);
    expect(out.filter((r) => r.status === 402)).toHaveLength(6);
    expect(await rows(id)).toHaveLength(10);
  });

  it("cannot be pushed past the same job twice by saves arriving at the same moment", async () => {
    const id = await member("pro");
    const j = await job();
    const out = await Promise.all(Array.from({ length: 6 }, () => call("POST", j.slug)));
    expect(out.filter((r) => r.status === 201)).toHaveLength(1);
    expect(out.filter((r) => r.status === 200)).toHaveLength(5);
    expect(await rows(id)).toHaveLength(1);
  });

  it("stops at the 500-entry cap, even for Pro", async () => {
    const id = await member("pro");
    await pool.query(
      `INSERT INTO job_applications (id, user_id, company) SELECT gen_random_uuid()::text, $1, 'Co ' || n FROM generate_series(1, 500) n`,
      [id]
    );
    const res = await call("POST", (await job()).slug);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ upgradeRequired: false, error: expect.stringMatching(/500/) });
    expect(await rows(id)).toHaveLength(500);
  });

  it("refuses jobs that are hidden, expired or unknown", async () => {
    const id = await member();
    expect((await call("POST", (await job({ status: "hidden" })).slug)).status).toBe(410);
    expect((await call("POST", (await job({ status: "expired" })).slug)).status).toBe(410);
    expect((await call("POST", (await job({ expires: "-1 day" })).slug)).status).toBe(410);
    expect((await call("POST", "no-such-job-0000000000")).status).toBe(410);
    expect(await rows(id)).toHaveLength(0);
  });

  it("still reports a saved job as saved after it closes, and never un-hides a hidden one", async () => {
    const id = await member();
    const j = await job();
    await call("POST", j.slug);
    await pool.query("UPDATE jobs SET status = 'expired' WHERE id = $1", [j.id]);
    expect(await (await call("POST", j.slug)).json()).toMatchObject({ already: true });
    await pool.query("UPDATE jobs SET status = 'hidden' WHERE id = $1", [j.id]);
    expect((await call("POST", j.slug)).status).toBe(410);
    expect(await rows(id)).toHaveLength(1);
  });

  it("keeps the entry and its copy when the job is deleted, and lets a deleted entry be saved again", async () => {
    const id = await member();
    const j = await job();
    await call("POST", j.slug);
    await pool.query("DELETE FROM jobs WHERE id = $1", [j.id]);
    const [row] = await rows(id);
    expect(row.job_id).toBeNull();
    expect(row.job_snapshot.title).toBe("Data Analyst");

    const k = await job();
    await call("POST", k.slug);
    await pool.query("DELETE FROM job_applications WHERE user_id = $1 AND job_id = $2", [id, k.id]);
    expect((await call("POST", k.slug)).status).toBe(201);
  });

  it("goes away with the account", async () => {
    const id = await member();
    await call("POST", (await job()).slug);
    await deleteUserAccount(id);
    expect(await rows(id)).toHaveLength(0);
  });

  it("limits how often it can be tried", async () => {
    await member("pro");
    const j = await job();
    let last = 0;
    for (let i = 0; i < 62; i++) last = (await call("POST", j.slug)).status;
    expect(last).toBe(429);
  });
});

describe("the Expired badge", () => {
  it("is on for a saved job that is no longer listed, and only then", async () => {
    const { listApplications, createApplication } = await import("@/lib/db");
    const id = await member("pro");
    const open = await job();
    const closing = await job();
    const hiding = await job();
    const going = await job();
    for (const j of [open, closing, hiding, going]) await call("POST", j.slug);
    await createApplication(id, { company: "Typed By Hand" });
    const state = async () =>
      Object.fromEntries((await listApplications(id)).map((a) => [a.company === "Typed By Hand" ? "hand" : a.id, a.job_closed]));
    const idOf = async (jobId: string) => (await rows(id)).find((r) => r.job_id === jobId)?.id as string;
    const ids = { open: await idOf(open.id), closing: await idOf(closing.id), hiding: await idOf(hiding.id), going: await idOf(going.id) };

    let s = await state();
    expect([s[ids.open], s[ids.closing], s[ids.hiding], s[ids.going], s.hand]).toEqual([false, false, false, false, false]);

    await pool.query("UPDATE jobs SET expires_at = now() - interval '1 day' WHERE id = $1", [closing.id]);
    await pool.query("UPDATE jobs SET status = 'hidden' WHERE id = $1", [hiding.id]);
    await pool.query("DELETE FROM jobs WHERE id = $1", [going.id]);
    s = await state();
    expect([s[ids.open], s[ids.closing], s[ids.hiding], s[ids.going], s.hand]).toEqual([false, true, true, true, false]);
  });
});
