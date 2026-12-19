import { describe, it, expect, afterAll, beforeEach, vi } from "vitest";
import { randomUUID } from "node:crypto";
import pool, { createUser, upsertResume, listAdminAuditLog } from "@/lib/db";
import { emptyResume } from "@/lib/types";
import { backfillProfileRows, NOTICE_DAYS, previewProfileNotices, profileNoticeEmail, sendPolicy, sendProfileNotices } from "@/lib/profile-notice";
import { loadProfile, saveProfile } from "@/lib/member-profile";

let signedIn: { id: string; email: string } | null = null;
vi.mock("@/lib/auth", () => ({ auth: async () => (signedIn ? { user: { id: signedIn.id, email: signedIn.email } } : null) }));

const NOON = new Date("2026-12-15T06:30:00Z");
const users: string[] = [];

// The shared test database may hold members from other test files, so every check looks only at members made here.
async function member(o: { birthDate?: string | null; resume?: boolean; createdAt?: string } = {}) {
  const id = randomUUID();
  users.push(id);
  await createUser({ id, email: `pn-${id}@example.com`, passwordHash: "x", emailVerified: true });
  if (o.birthDate) await pool.query("UPDATE users SET birth_date = $2 WHERE id = $1", [id, o.birthDate]);
  if (o.birthDate === undefined && o.resume !== false) await pool.query("UPDATE users SET birth_date = NULL WHERE id = $1", [id]);
  if (o.resume !== false) {
    await upsertResume({ id: randomUUID(), userId: id, title: "Main", template: "classic", data: JSON.stringify({ ...emptyResume, contact: { fullName: "Pat", email: `pn-${id}@example.com` } }) });
  }
  return { id, email: `pn-${id}@example.com` };
}
const row = async (id: string) => (await pool.query("SELECT * FROM member_profiles WHERE user_id = $1", [id])).rows[0];
const sendOk = () => {
  const sent: { to: string; subject: string; text: string }[] = [];
  const send = vi.fn(async (m: { to: string; subject: string; text: string }) => {
    sent.push(m);
    return { sent: true };
  });
  return { sent, send };
};

afterAll(async () => {
  await pool.query("DELETE FROM users WHERE id = ANY($1)", [users]);
  await pool.end();
});
beforeEach(() => {
  signedIn = null;
});

describe("making rows for current members", () => {
  it("makes a hidden row for an adult with a resume, and not for anyone else", async () => {
    const adult = await member();
    const unanswered = await member({ birthDate: null });
    const noResume = await member({ resume: false });
    const teen = await member({ birthDate: "2010-06-01" });
    const turning18 = await member({ birthDate: "2008-12-16" }); // 18 tomorrow in India
    const exactly18 = await member({ birthDate: "2008-12-15" });
    while (!(await backfillProfileRows({ batchSize: 500, now: NOON, userIds: users })).done);
    for (const m of [adult, unanswered, exactly18]) {
      const r = await row(m.id);
      expect(r, m.id).toBeTruthy();
      expect(r).toMatchObject({ visible_from: null, notice_sent_at: null, hidden_at: null, headline: "", show_city: false, show_links: false });
      expect(r.slug).toMatch(/^[A-Za-z0-9_-]{16}$/);
      expect(r.resume_id).toBeTruthy();
    }
    for (const m of [noResume, teen, turning18]) expect(await row(m.id), m.id).toBeUndefined();
  });

  it("is safe to run twice, keeps a member's own profile, and works in small batches", async () => {
    const a = await member();
    const own = await member();
    await pool.query("UPDATE users SET birth_date = '1990-01-01' WHERE id = $1", [own.id]);
    const saved = await saveProfile(own.id, { headline: "Mine" }, NOON);
    if (!saved.ok) throw new Error("save failed");
    const before = (await row(own.id)).slug;
    let guard = 0;
    while (!(await backfillProfileRows({ batchSize: 1, now: NOON, userIds: users })).done && guard++ < 5000);
    const slugA = (await row(a.id)).slug;
    expect(await backfillProfileRows({ batchSize: 500, now: NOON, userIds: users })).toMatchObject({ created: 0, done: true });
    expect((await row(a.id)).slug).toBe(slugA);
    expect(await row(own.id)).toMatchObject({ slug: before, headline: "Mine" });
  });

  it("a made row is not visible to anyone until the notice has gone out", async () => {
    const owner = await member();
    const viewer = await member();
    while (!(await backfillProfileRows({ batchSize: 500, now: NOON, userIds: users })).done);
    const { slug } = await row(owner.id);
    expect((await loadProfile(slug, viewer.id, NOON)).status).toBe("not_found");
    expect((await loadProfile(slug, viewer.id, new Date("2030-01-01T00:00:00Z"))).status).toBe("not_found");
    const own = await loadProfile(slug, owner.id, NOON); // the owner can look at it
    expect(own.status === "ok" && !own.visibility.visible).toBe(true);
  });
});

describe("the send rule", () => {
  it("is off unless switched on, and off production it only reaches the test list", () => {
    expect(sendPolicy({})).toEqual({ mode: "off" });
    expect(sendPolicy({ PROFILE_NOTICES: "yes", VERCEL_ENV: "production" })).toEqual({ mode: "off" });
    expect(sendPolicy({ PROFILE_NOTICES: "send", VERCEL_ENV: "production" })).toEqual({ mode: "everyone" });
    expect(sendPolicy({ PROFILE_NOTICES: "send", VERCEL_ENV: "preview", NOTICE_TEST_RECIPIENTS: "A@x.com, b@x.com" })).toEqual({ mode: "allowlist", emails: new Set(["a@x.com", "b@x.com"]) });
    expect(sendPolicy({ PROFILE_NOTICES: "send" })).toEqual({ mode: "allowlist", emails: new Set() });
    expect(sendPolicy({ PROFILE_NOTICES: "send", VERCEL_ENV: "development", NOTICE_TEST_RECIPIENTS: "" })).toEqual({ mode: "allowlist", emails: new Set() });
  });
});

describe("sending the notice", () => {
  async function waiting() {
    const m = await member();
    while (!(await backfillProfileRows({ batchSize: 500, now: NOON, userIds: users })).done);
    return m;
  }

  it("emails the member, and records the date 14 days later", async () => {
    const m = await waiting();
    const { sent, send } = sendOk();
    const out = await sendProfileNotices({ now: NOON, env: { PROFILE_NOTICES: "send", VERCEL_ENV: "preview", NOTICE_TEST_RECIPIENTS: m.email }, send, limit: 500 });
    expect(out).toMatchObject({ sent: 1, failed: 0, policy: "allowlist" });
    expect(sent.map((x) => x.to)).toEqual([m.email]);
    const r = await row(m.id);
    expect(r.notice_sent_at.toISOString()).toBe(NOON.toISOString());
    expect(r.visible_from.toISOString()).toBe(new Date(NOON.getTime() + NOTICE_DAYS * 86_400_000).toISOString());
    expect(sent[0].subject).toContain("29 December 2026");
    expect(sent[0].text).toContain("/dashboard/profile");
  });

  it("the profile appears only after the visible date", async () => {
    const owner = await waiting();
    const viewer = await member();
    await sendProfileNotices({ now: NOON, env: { PROFILE_NOTICES: "send", NOTICE_TEST_RECIPIENTS: owner.email }, send: sendOk().send, limit: 500 });
    const { slug } = await row(owner.id);
    const at = (iso: string) => loadProfile(slug, viewer.id, new Date(iso)).then((l) => l.status);
    expect(await at("2026-12-15T06:30:00Z")).toBe("not_found"); // the day of the notice
    expect(await at("2026-12-29T06:29:00Z")).toBe("not_found"); // one minute before 14 days
    expect(await at("2026-12-29T06:30:00Z")).toBe("ok"); // 14 days after
  });

  it("says what is shown, who sees it and how to hide it, and promises nothing it does not do", () => {
    const t = profileNoticeEmail({ visibleOn: "29 December 2026" }).text;
    for (const part of ["signed in", "verified email", "never listed on Google", "same switches and never has links", "phone number or email address there", "/dashboard/profile", "hide your profile"]) expect(t, part).toContain(part);
    expect(t).toMatch(/photo, date of birth, nationality and visa status are never shown/);
  });

  it("sends nothing at all when switched off, and nothing to real members from staging", async () => {
    const m = await waiting();
    const real = await waiting();
    const { sent, send } = sendOk();
    expect(await sendProfileNotices({ now: NOON, env: {}, send, limit: 500 })).toEqual({ sent: 0, skipped: 0, failed: 0, policy: "off" });
    expect(await sendProfileNotices({ now: NOON, env: { PROFILE_NOTICES: "send", VERCEL_ENV: "preview" }, send, limit: 500 })).toMatchObject({ sent: 0, policy: "allowlist" });
    const only = await sendProfileNotices({ now: NOON, env: { PROFILE_NOTICES: "send", VERCEL_ENV: "preview", NOTICE_TEST_RECIPIENTS: m.email }, send, limit: 500 });
    expect(only.sent).toBe(1);
    expect(sent.map((x) => x.to)).toEqual([m.email]);
    expect((await row(real.id)).visible_from).toBeNull();
    expect((await row(real.id)).notice_sent_at).toBeNull();
  });

  it("never emails the same member twice, even with two runs at once", async () => {
    const m = await waiting();
    const { sent, send } = sendOk();
    const env = { PROFILE_NOTICES: "send", VERCEL_ENV: "preview", NOTICE_TEST_RECIPIENTS: m.email };
    await Promise.all([sendProfileNotices({ now: NOON, env, send, limit: 500 }), sendProfileNotices({ now: NOON, env, send, limit: 500 })]);
    await sendProfileNotices({ now: new Date("2026-12-16T06:30:00Z"), env, send, limit: 500 });
    expect(sent.filter((x) => x.to === m.email)).toHaveLength(1);
  });

  it("undoes the date when the email fails, so the member is tried again", async () => {
    const m = await waiting();
    const env = { PROFILE_NOTICES: "send", VERCEL_ENV: "preview", NOTICE_TEST_RECIPIENTS: m.email };
    const out = await sendProfileNotices({ now: NOON, env, send: async () => ({ sent: false, reason: "down" }), limit: 500 });
    expect(out).toMatchObject({ sent: 0, failed: 1 });
    expect(await row(m.id)).toMatchObject({ visible_from: null, notice_sent_at: null });
    const thrown = await sendProfileNotices({ now: NOON, env, send: async () => { throw new Error("boom"); }, limit: 500 });
    expect(thrown.failed).toBe(1);
    expect(await row(m.id)).toMatchObject({ visible_from: null, notice_sent_at: null });
    const again = await sendProfileNotices({ now: NOON, env, send: sendOk().send, limit: 500 });
    expect(again.sent).toBe(1);
  });

  it("skips a member who hid their profile, was taken down, or turned out to be under 18", async () => {
    const hidden = await waiting();
    const down = await waiting();
    const teen = await waiting();
    await pool.query("UPDATE member_profiles SET hidden_at = now() WHERE user_id = $1", [hidden.id]);
    await pool.query("UPDATE member_profiles SET disabled_at = now() WHERE user_id = $1", [down.id]);
    await pool.query("UPDATE users SET birth_date = '2010-01-01' WHERE id = $1", [teen.id]);
    const { sent, send } = sendOk();
    const env = { PROFILE_NOTICES: "send", VERCEL_ENV: "preview", NOTICE_TEST_RECIPIENTS: [hidden, down, teen].map((m) => m.email).join(",") };
    const out = await sendProfileNotices({ now: NOON, env, send, limit: 500 });
    expect(out.sent).toBe(0);
    expect(sent).toHaveLength(0);
    for (const m of [hidden, down, teen]) expect((await row(m.id)).visible_from, m.id).toBeNull();
  });

  it("the preview counts without sending or changing anything", async () => {
    const m = await waiting();
    const before = await row(m.id);
    const p = await previewProfileNotices({ now: NOON, env: { PROFILE_NOTICES: "send", VERCEL_ENV: "preview", NOTICE_TEST_RECIPIENTS: m.email } });
    expect(p.waiting).toBeGreaterThanOrEqual(1);
    expect(p.wouldSend).toBe(1);
    expect(p.blocked).toBe(p.waiting - 1);
    expect(await row(m.id)).toEqual(before);
    expect((await previewProfileNotices({ now: NOON, env: {} })).wouldSend).toBe(0);
  });
});

describe("the admin route", () => {
  const call = async (body: unknown) => (await import("@/app/api/admin/profile-notices/route")).POST(new Request("http://x", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));

  it("is for the admin only, and 'send' does nothing while sending is switched off", async () => {
    expect((await call({ action: "preview" })).status).toBe(401);
    const admin = await member();
    signedIn = admin;
    expect((await call({ action: "preview" })).status).toBe(401); // a member, not the admin
    vi.stubEnv("ADMIN_EMAIL", admin.email);
    vi.stubEnv("PROFILE_NOTICES", "");
    expect((await call({ action: "explode" })).status).toBe(400);
    expect((await call({ action: "send", limit: 9999 })).status).toBe(400);
    const preview = await call({ action: "preview" });
    expect(preview.status).toBe(200);
    expect((await preview.json()).policy).toBe("off");
    const off = await call({ action: "send" });
    expect(off.status).toBe(409);
    const rows = await call({ action: "create_rows", limit: 5 });
    expect(rows.status).toBe(200);
    expect((await listAdminAuditLog(20)).some((l) => l.action === "profile_rows_created" && l.admin_user_id === admin.id)).toBe(true);
    vi.unstubAllEnvs();
  });
});

describe("review fixes", () => {
  const envFor = (...ms: { email: string }[]) => ({ PROFILE_NOTICES: "send", VERCEL_ENV: "preview", NOTICE_TEST_RECIPIENTS: ms.map((m) => m.email).join(",") });

  it("members who would be skipped never block the ones behind them", async () => {
    const teens = [await member(), await member(), await member()];
    const adult = await member();
    while (!(await backfillProfileRows({ batchSize: 500, now: NOON, userIds: users })).done);
    // They gave a birth date after their row was made, so the row is waiting but must never be emailed.
    for (const t of teens) await pool.query("UPDATE users SET birth_date = '2012-01-01' WHERE id = $1", [t.id]);
    await pool.query("UPDATE member_profiles SET created_at = '2000-01-01' WHERE user_id = ANY($1)", [teens.map((t) => t.id)]); // front of the queue
    const { sent, send } = sendOk();
    const out = await sendProfileNotices({ now: NOON, env: envFor(...teens, adult), send, limit: 1 });
    expect(out.sent).toBe(1);
    expect(sent.map((x) => x.to)).toEqual([adult.email]);
    // And a real member that is not on the test list does not stand in the way either.
    const other = await member();
    const later = await member();
    while (!(await backfillProfileRows({ batchSize: 500, now: NOON, userIds: users })).done);
    await pool.query("UPDATE member_profiles SET created_at = '2000-01-02' WHERE user_id = $1", [other.id]);
    const again = await sendProfileNotices({ now: NOON, env: envFor(later), send: sendOk().send, limit: 1 });
    expect(again.sent).toBe(1);
    expect((await row(other.id)).notice_sent_at).toBeNull();
  });

  it("the visible date is written only after the email has gone", async () => {
    const m = await member();
    while (!(await backfillProfileRows({ batchSize: 500, now: NOON, userIds: users })).done);
    let during: { notice_sent_at: Date | null; visible_from: Date | null } | undefined;
    const out = await sendProfileNotices({
      now: NOON,
      env: envFor(m),
      limit: 5,
      send: async () => {
        during = await row(m.id);
        return { sent: true };
      },
    });
    expect(out.sent).toBe(1);
    expect(during!.notice_sent_at).not.toBeNull();
    expect(during!.visible_from).toBeNull(); // while the email is being sent the profile is still hidden
    expect((await row(m.id)).visible_from).not.toBeNull();
  });

  it("a run that dies after the claim leaves the profile hidden, is not retried, and is counted as stuck", async () => {
    const m = await member();
    while (!(await backfillProfileRows({ batchSize: 500, now: NOON, userIds: users })).done);
    await pool.query("UPDATE member_profiles SET notice_sent_at = $2 WHERE user_id = $1", [m.id, NOON]); // what a killed run leaves behind
    const { sent, send } = sendOk();
    await sendProfileNotices({ now: new Date("2026-12-16T06:30:00Z"), env: envFor(m), send, limit: 200 });
    expect(sent).toHaveLength(0);
    expect((await row(m.id)).visible_from).toBeNull();
    expect((await previewProfileNotices({ now: NOON, env: envFor(m) })).stuck).toBeGreaterThanOrEqual(1);
  });
});
