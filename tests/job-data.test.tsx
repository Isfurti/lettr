import { describe, it, expect, afterAll, beforeEach, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
let signedIn: string | null = null;
vi.mock("@/lib/auth", () => ({ auth: async () => (signedIn ? { user: { id: signedIn, email: "x@example.com" } } : null) }));

import pool, { createUser, upsertResume, deleteUserAccount } from "@/lib/db";
import { emptyResume, type ResumeData } from "@/lib/types";
import { ensureSearchProfile } from "@/lib/search-profile";
import { deleteAllJobData, exportJobData, setSuggestedJobsOn, suggestedJobsOff } from "@/lib/job-data";
import { backfillProfileRows } from "@/lib/profile-notice";
import { matchMember, runMatchSlice, memberSlice } from "@/lib/matching";

const users: string[] = [];
const jobs: string[] = [];
afterAll(async () => {
  if (jobs.length) await pool.query("DELETE FROM jobs WHERE id = ANY($1)", [jobs]);
  if (users.length) await pool.query("DELETE FROM users WHERE id = ANY($1)", [users]);
  await pool.end();
});
beforeEach(() => {
  signedIn = null;
});

async function job(title = "Data Analyst") {
  const id = randomUUID();
  jobs.push(id);
  await pool.query(
    `INSERT INTO jobs (id, source, source_job_id, company_name, title, apply_url, slug, expires_at)
     VALUES ($1,'greenhouse:acme',$1,'Acme',$2,'https://example.com/a',$3, now() + interval '30 days')`,
    [id, title, `job-${id.replace(/-/g, "").slice(0, 12)}`]
  );
  return id;
}

/** A member with a resume, a search profile, matches, alerts, a profile page and a tracker entry. */
async function fullMember() {
  const id = randomUUID();
  users.push(id);
  await createUser({ id, email: `jd-${id}@example.com`, passwordHash: "x", emailVerified: true, countryCode: "IN", pricingTier: "value" });
  const data: ResumeData = { ...emptyResume, contact: { ...emptyResume.contact, location: "Pune, India" }, skills: ["Python", "SQL"] };
  const resumeId = randomUUID();
  await upsertResume({ id: resumeId, userId: id, title: "R", template: "classic", data: JSON.stringify(data) });
  await pool.query("UPDATE users SET birth_date = '1990-05-05' WHERE id = $1", [id]);
  await ensureSearchProfile(id);
  const j1 = await job("Analyst One");
  const j2 = await job("Analyst Two");
  await pool.query("INSERT INTO job_matches (id, user_id, job_id, score, state, suggested_on) VALUES ($1,$2,$3,5,'suggested','2026-12-15')", [randomUUID(), id, j1]);
  await pool.query("INSERT INTO job_matches (id, user_id, job_id, score, state) VALUES ($1,$2,$3,0,'dismissed')", [randomUUID(), id, j2]);
  await pool.query("INSERT INTO job_alerts (id, user_id, query, frequency, unsubscribe_token_hash) VALUES ($1,$2,$3,'daily',$4)", [randomUUID(), id, JSON.stringify({ q: "analyst" }), `hash-${randomUUID()}`]);
  const slug = randomUUID().replace(/-/g, "") + "ab";
  await pool.query("INSERT INTO member_profiles (user_id, resume_id, slug, headline, show_city) VALUES ($1,$2,$3,'Hello',true)", [id, resumeId, slug]);
  await pool.query("INSERT INTO job_applications (id, user_id, company, job_id, job_snapshot) VALUES ($1,$2,'Acme',$3,$4)", [randomUUID(), id, j1, JSON.stringify({ title: "Analyst One" })]);
  return { id, resumeId, slug, j1 };
}

const count = async (table: string, id: string, col = "user_id") => (await pool.query(`SELECT count(*)::int AS n FROM ${table} WHERE ${col} = $1`, [id])).rows[0].n as number;
const JOB_TABLES = ["search_profiles", "job_matches", "job_alerts", "member_profiles"];

describe("Download my job data", () => {
  it("holds the member's search profile, matches, alerts, profile page and date of birth, and nothing else", async () => {
    const a = await fullMember();
    const other = await fullMember();
    const out = await exportJobData(a.id, new Date("2026-12-16T05:00:00Z"));
    expect(out).toMatchObject({
      exportedAt: "2026-12-16T05:00:00.000Z",
      suggestedJobsOn: true,
      dateOfBirth: "1990-05-05",
      searchProfile: { skills: ["Python", "SQL"], locations: ["Pune, India"] },
      profilePage: { address: `/p/${a.slug}`, headline: "Hello", showCity: true, hiddenByMember: false },
    });
    expect(out!.jobMatches.map((m) => m.state).sort()).toEqual(["dismissed", "suggested"]);
    expect(out!.jobMatches.find((m) => m.state === "suggested")).toMatchObject({ jobTitle: "Analyst One", company: "Acme", suggestedOn: "2026-12-15" });
    expect(out!.jobAlerts).toEqual([expect.objectContaining({ search: { q: "analyst" }, frequency: "daily", paused: false })]);
    const text = JSON.stringify(out);
    expect(text).not.toContain("hash-"); // the unsubscribe token hash
    expect(text).not.toContain(other.slug);
    expect(text).not.toContain(other.id);
  });

  it("is null for an account that does not exist", async () => {
    expect(await exportJobData(randomUUID())).toBeNull();
  });
});

describe("Delete all my job data", () => {
  it("empties every jobs table for that member and no one else's, and keeps the tracker and resumes", async () => {
    const a = await fullMember();
    const b = await fullMember();
    for (const t of JOB_TABLES) expect(await count(t, a.id)).toBeGreaterThan(0);
    const res = await deleteAllJobData(a.id);
    expect(res).toEqual({ searchProfile: 1, jobMatches: 2, jobAlerts: 1, jobReports: 0, profilePage: 1 });
    for (const t of JOB_TABLES) {
      expect(await count(t, a.id)).toBe(0);
      expect(await count(t, b.id)).toBeGreaterThan(0);
    }
    expect(await count("job_applications", a.id)).toBe(1);
    expect(await count("resumes", a.id)).toBe(1);
    expect(await suggestedJobsOff(a.id)).toBe(true);
    expect(await suggestedJobsOff(b.id)).toBe(false);
    // The date of birth belongs to the account, so it stays.
    expect((await exportJobData(a.id))!.dateOfBirth).toBe("1990-05-05");
  });

  it("is safe to repeat and says nothing is left", async () => {
    const a = await fullMember();
    await deleteAllJobData(a.id);
    expect(await deleteAllJobData(a.id)).toEqual({ searchProfile: 0, jobMatches: 0, jobAlerts: 0, jobReports: 0, profilePage: 0 });
    expect(await deleteAllJobData(randomUUID())).toBeNull();
  });

  it("keeps a profile an admin took down, emptied and hidden, so deleting cannot undo the takedown", async () => {
    const a = await fullMember();
    await pool.query("UPDATE member_profiles SET disabled_at = now(), disabled_reason = 'spam', visible_from = now(), show_phone = true, show_email = true, contact_email = 'x@y.co', content = '{\"about\":\"private words\"}'::jsonb WHERE user_id = $1", [a.id]);
    const res = await deleteAllJobData(a.id);
    expect(res!.profilePage).toBe(1);
    const row = (await pool.query("SELECT * FROM member_profiles WHERE user_id = $1", [a.id])).rows[0];
    expect(row).toMatchObject({ resume_id: null, headline: "", show_city: false, show_links: false, visible_from: null, slug: a.slug });
    expect(row).toMatchObject({ show_phone: false, show_email: false, content: null, contact_email: null });
    expect(row.disabled_at).not.toBeNull();
    expect(row.hidden_at).not.toBeNull();
  });

  it("exports what the member wrote for the page and the two contact switches", async () => {
    const a = await fullMember();
    await pool.query("UPDATE member_profiles SET show_phone = true, contact_email = 'pia.work@example.com', content = '{\"about\":\"my words\"}'::jsonb WHERE user_id = $1", [a.id]);
    const out = await exportJobData(a.id, new Date("2026-12-16T05:00:00Z"));
    expect(out!.profilePage).toMatchObject({ showPhone: true, showEmail: false, contactEmail: "pia.work@example.com", content: { about: "my words" } });
  });

  it("does not rebuild the search profile until Suggested jobs are turned back on", async () => {
    const a = await fullMember();
    await deleteAllJobData(a.id);
    expect(await ensureSearchProfile(a.id)).toBeNull();
    expect(await count("search_profiles", a.id)).toBe(0);
    expect(await setSuggestedJobsOn(a.id)).toBe(true);
    expect(await suggestedJobsOff(a.id)).toBe(false);
    expect((await ensureSearchProfile(a.id))?.skills).toEqual(["Python", "SQL"]);
  });

  it("keeps the one-time profile notice from making a profile page for them afterwards, even after Suggested is on again", async () => {
    const a = await fullMember();
    await deleteAllJobData(a.id);
    await setSuggestedJobsOn(a.id);
    await backfillProfileRows({ userIds: [a.id] });
    expect(await count("member_profiles", a.id)).toBe(0);
  });

  it("deleting the whole account removes the same tables", async () => {
    const a = await fullMember();
    await deleteUserAccount(a.id);
    for (const t of JOB_TABLES) expect(await count(t, a.id)).toBe(0);
  });
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A delete that has locked the member's row but not finished: the state other jobs can run into. */
async function deleteInProgress(userId: string, extra: string[]) {
  const c = await pool.connect();
  await c.query("BEGIN");
  await c.query("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", [userId]);
  for (const q of extra) await c.query(q, [userId]);
  return {
    finish: async () => {
      await c.query("COMMIT");
      c.release();
    },
  };
}

describe("a delete that happens while other jobs are running", () => {
  it("matching: finds Suggested jobs normally, but adds nothing once a delete finished while it was scoring", async () => {
    const pj = randomUUID();
    jobs.push(pj);
    await pool.query(
      `INSERT INTO jobs (id, source, source_job_id, company_name, title, apply_url, slug, country_code, remote, description_text, skill_tokens, status, first_seen_at, last_seen_at, expires_at)
       VALUES ($1,'greenhouse:acme',$1,'Acme','Python Developer','https://example.com/a',$2,'IN',true,'We use Python daily.',ARRAY['python'],'active',now(),now(), now() + interval '30 days')`,
      [pj, `job-${pj.replace(/-/g, "").slice(0, 12)}`]
    );
    const ok = await fullMember();
    await pool.query("DELETE FROM job_matches WHERE user_id = $1", [ok.id]);
    expect((await matchMember(ok.id)).suggested).toBeGreaterThan(0);

    const m = await fullMember();
    await pool.query("DELETE FROM job_matches WHERE user_id = $1", [m.id]);
    const d = await deleteInProgress(m.id, [
      "DELETE FROM search_profiles WHERE user_id = $1",
      "UPDATE users SET suggested_off_at = now(), job_data_deleted_at = now() WHERE id = $1",
    ]);
    const run = matchMember(m.id);
    await sleep(400);
    await d.finish();
    const r = await run;
    expect(r.suggested).toBe(0);
    expect(await count("job_matches", m.id)).toBe(0);
    expect(await count("search_profiles", m.id)).toBe(0);
  });

  it("matching: a member with Suggested switched off is not even picked up by the slice", async () => {
    const m = await fullMember();
    await pool.query("UPDATE users SET suggested_off_at = now() WHERE id = $1", [m.id]); // switched off, profile row left in place
    const res = await runMatchSlice(memberSlice(m.id), { budgetMs: 60_000 });
    expect(res.failed).toBe(0);
    expect(await count("job_matches", m.id)).toBe(2); // untouched: the two rows from fullMember
    expect((await matchMember(m.id)).suggested).toBe(0);
  });

  it("opening the tracker while a delete is running does not rebuild the search profile", async () => {
    const m = await fullMember();
    await pool.query("DELETE FROM search_profiles WHERE user_id = $1", [m.id]);
    const d = await deleteInProgress(m.id, ["UPDATE users SET suggested_off_at = now(), job_data_deleted_at = now() WHERE id = $1"]);
    const run = ensureSearchProfile(m.id);
    await sleep(400);
    await d.finish();
    expect(await run).toBeNull();
    expect(await count("search_profiles", m.id)).toBe(0);
  });

  it("the one-time profile batch does not make a page for a member whose delete finishes first", async () => {
    const m = await fullMember();
    await pool.query("DELETE FROM member_profiles WHERE user_id = $1", [m.id]);
    const d = await deleteInProgress(m.id, ["UPDATE users SET job_data_deleted_at = now() WHERE id = $1"]);
    const run = backfillProfileRows({ userIds: [m.id] });
    await sleep(400);
    await d.finish();
    expect((await run).created).toBe(0);
    expect(await count("member_profiles", m.id)).toBe(0);
  });
});

describe("the /api/account/job-data route", () => {
  const call = async (method: "GET" | "DELETE" | "PUT", body?: unknown) => {
    const mod = await import("@/app/api/account/job-data/route");
    const req = new Request("https://x.test/api/account/job-data", { method, headers: { "Content-Type": "application/json" }, body: method === "GET" || body === undefined ? undefined : JSON.stringify(body) });
    return (mod[method] as (r: Request) => Promise<Response>)(req);
  };

  it("answers 401 to everyone signed out", async () => {
    for (const m of ["GET", "DELETE", "PUT"] as const) expect((await call(m, { confirm: true, suggested: true })).status).toBe(401);
  });

  it("downloads a JSON file for the signed-in member", async () => {
    const a = await fullMember();
    signedIn = a.id;
    const res = await call("GET");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="lettr-job-data-\d{4}-\d{2}-\d{2}\.json"$/);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect((await res.json()).profilePage.address).toBe(`/p/${a.slug}`);
  });

  it("deletes only with an explicit confirm", async () => {
    const a = await fullMember();
    signedIn = a.id;
    for (const bad of [undefined, {}, { confirm: "true" }, { confirm: 1 }, { confirm: false }]) expect((await call("DELETE", bad)).status).toBe(400);
    expect(await count("job_alerts", a.id)).toBe(1);
    const res = await call("DELETE", { confirm: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, deleted: { jobAlerts: 1 } });
    expect(await count("job_alerts", a.id)).toBe(0);
  });

  it("bad delete requests do not use up the member's delete limit", async () => {
    const a = await fullMember();
    signedIn = a.id;
    for (let i = 0; i < 12; i++) expect((await call("DELETE", {})).status).toBe(400);
    expect((await call("DELETE", { confirm: true })).status).toBe(200);
  });

  it("turns Suggested jobs on, and nothing else", async () => {
    const a = await fullMember();
    signedIn = a.id;
    await deleteAllJobData(a.id);
    expect((await call("PUT", { suggested: false })).status).toBe(400);
    expect((await call("PUT", {})).status).toBe(400);
    expect(await suggestedJobsOff(a.id)).toBe(true);
    expect((await call("PUT", { suggested: true })).status).toBe(200);
    expect(await suggestedJobsOff(a.id)).toBe(false);
  });
});

describe("the screens", () => {
  it("offer download and delete, ask before deleting, and only show 'turn on' when Suggested is off", async () => {
    const { JobDataControls } = await import("@/components/profile/JobDataControls");
    const on = renderToStaticMarkup(<JobDataControls suggestedOff={false} />);
    expect(on).toContain("Download my job data");
    expect(on).toContain("Delete all my job data");
    expect(on).not.toContain("Turn Suggested jobs on");
    expect(on).not.toContain("Yes, delete it all"); // the confirm step opens on click
    expect(renderToStaticMarkup(<JobDataControls suggestedOff />)).toContain("Turn Suggested jobs on");
  });

  it("shows the 'deleted' message after the page reloads, and keeps its status and alert areas on the page", async () => {
    const { JobDataControls } = await import("@/components/profile/JobDataControls");
    const html = renderToStaticMarkup(<JobDataControls suggestedOff justDeleted />);
    expect(html).toContain("Your job data is deleted");
    const plain = renderToStaticMarkup(<JobDataControls suggestedOff={false} />);
    expect(plain).toContain('role="status"');
    expect(plain).toContain('role="alert"');
  });

  it("the Suggested box says why it is empty when it was switched off", async () => {
    const { SuggestedJobs } = await import("@/components/applications/SuggestedJobs");
    const html = renderToStaticMarkup(<SuggestedJobs initial={[]} hasProfile={false} suggestedOff onSaved={() => {}} />);
    expect(html).toContain("Suggested jobs are off");
    expect(html).toContain("/dashboard/profile");
    expect(renderToStaticMarkup(<SuggestedJobs initial={[]} hasProfile={false} onSaved={() => {}} />)).toContain("Add a resume");
  });
});
