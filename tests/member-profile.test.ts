import { describe, it, expect, afterAll, beforeEach, vi } from "vitest";
import { randomUUID } from "node:crypto";
import pool, { createUser, upsertResume, listAdminAuditLog } from "@/lib/db";
import { emptyResume, type ResumeData } from "@/lib/types";
import {
  createProfileReport,
  dismissProfileReport,
  deleteProfile,
  getOwnProfile,
  listProfileReports,
  loadProfile,
  loadProfileForDownload,
  newSlug,
  profileVisibility,
  saveProfile,
  setProfileTakedown,
  sharedResume,
} from "@/lib/member-profile";
import { afterSignIn, parseProfileContinue, profileContinue } from "@/lib/after-sign-in";

let signedIn: { id: string; email: string } | null = null;
vi.mock("@/lib/auth", () => ({ auth: async () => (signedIn ? { user: { id: signedIn.id, email: signedIn.email } } : null) }));

const NOON = new Date("2026-12-15T06:30:00Z"); // 15 December in India
const users: string[] = [];
// Profiles made in these tests start visible at the fixed date, not at whatever the clock says.
const save = (id: string, patch: Parameters<typeof saveProfile>[1]) => saveProfile(id, patch, NOON);
const SECRET_EMAIL = "private.person@example.com";
const SECRET_PHONE = "+91 98765 43210";

function resumeData(over: Partial<ResumeData["contact"]> = {}): ResumeData {
  return {
    ...emptyResume,
    contact: {
      fullName: "Asha Verma",
      email: SECRET_EMAIL,
      phone: SECRET_PHONE,
      location: "Pune, India",
      linkedin: "https://linkedin.com/in/asha",
      website: "https://asha.example.com",
      nationality: "Indian",
      visaStatus: "Citizen",
      dateOfBirth: "1990-01-01",
      ...over,
    },
    summary: "Data analyst who loves clean dashboards.",
    experience: [{ id: "e1", company: "Acme", role: "Analyst", startDate: "2020", endDate: "Present", bullets: ["Built reports"] }],
    skills: ["SQL", "Python"],
    projects: [{ id: "p1", name: "Dash", link: "https://github.com/asha/dash", description: "A dashboard" }],
    customization: { accentColor: "#123456", showPhoto: true, photoDataUrl: "data:image/png;base64,AAAA" },
  };
}

async function member(o: { verified?: boolean; birthDate?: string | null; resume?: boolean } = {}) {
  const id = randomUUID();
  users.push(id);
  await createUser({ id, email: `mp-${id}@example.com`, passwordHash: "x", emailVerified: o.verified ?? true, name: "Asha" });
  // Everyone answers the date-of-birth question unless a test says otherwise; a profile cannot be made without it.
  const dob = o.birthDate === undefined ? "1990-01-01" : o.birthDate;
  if (dob) await pool.query("UPDATE users SET birth_date = $2 WHERE id = $1", [id, dob]);
  let resumeId: string | null = null;
  if (o.resume !== false) {
    resumeId = randomUUID();
    await upsertResume({ id: resumeId, userId: id, title: "Main", template: "classic", data: JSON.stringify(resumeData()) });
  }
  signedIn = { id, email: `mp-${id}@example.com` };
  return { id, resumeId, email: `mp-${id}@example.com` };
}

afterAll(async () => {
  await pool.query("DELETE FROM member_profile_reports WHERE profile_user_id = ANY($1) OR reporter_email LIKE 'mp-%'", [users]);
  await pool.query("DELETE FROM users WHERE id = ANY($1)", [users]);
  await pool.end();
});
beforeEach(() => {
  signedIn = null;
});

describe("who can see a profile", () => {
  const base = { resume_id: "r1", hidden_at: null, visible_from: new Date("2026-12-01T00:00:00Z") as Date | null, disabled_at: null };

  it("is visible to adults who have a resume and have not hidden it", () => {
    expect(profileVisibility(base, "1990-05-05", NOON)).toEqual({ visible: true });
    expect(profileVisibility(base, null, NOON)).toEqual({ visible: true }); // an existing member who has not answered counts as an adult
    // No visible date means nobody scheduled it: hidden, however old the row.
    expect(profileVisibility({ ...base, visible_from: null }, null, NOON)).toEqual({ visible: false, reason: "not_yet" });
  });

  it("follows the age rule at the boundaries, on India's date", () => {
    const born = "2008-12-16"; // turns 18 on 16 December 2026
    expect(profileVisibility(base, born, new Date("2026-12-15T18:29:00Z"))).toEqual({ visible: false, reason: "under_18" }); // 23:59 on the 15th
    expect(profileVisibility(base, born, new Date("2026-12-15T18:31:00Z"))).toEqual({ visible: true }); // 00:01 on the 16th, exactly 18
    expect(profileVisibility(base, "2010-01-01", NOON)).toEqual({ visible: false, reason: "under_18" }); // 16 years old
    expect(profileVisibility(base, "2008-12-15", NOON)).toEqual({ visible: true }); // exactly 18 today
  });

  it("is hidden by the member's switch, an admin takedown, a deleted resume, or a date still to come", () => {
    expect(profileVisibility({ ...base, hidden_at: NOON }, null, NOON)).toEqual({ visible: false, reason: "hidden" });
    expect(profileVisibility({ ...base, disabled_at: NOON }, null, NOON)).toEqual({ visible: false, reason: "taken_down" });
    expect(profileVisibility({ ...base, resume_id: null }, null, NOON)).toEqual({ visible: false, reason: "no_resume" });
    const later = new Date("2026-12-29T06:30:00Z");
    expect(profileVisibility({ ...base, visible_from: later }, null, NOON)).toEqual({ visible: false, reason: "not_yet" });
    expect(profileVisibility({ ...base, visible_from: later }, null, later)).toEqual({ visible: true });
    // A takedown wins over everything else.
    expect(profileVisibility({ ...base, hidden_at: NOON, disabled_at: NOON }, null, NOON)).toEqual({ visible: false, reason: "taken_down" });
  });
});

describe("what a profile shows", () => {
  it("never carries email, phone, date of birth, nationality, visa status or the photo", () => {
    const s = sharedResume(resumeData(), { showCity: true, showLinks: true });
    const text = JSON.stringify(s);
    for (const secret of [SECRET_EMAIL, SECRET_PHONE, "1990-01-01", "Indian", "Citizen", "data:image"]) expect(text, secret).not.toContain(secret);
    expect(s.customization?.showPhoto).toBe(false);
    expect(s.customization?.accentColor).toBe("#123456");
  });

  it("shows the city and the links only when the member ticked them", () => {
    const off = sharedResume(resumeData(), { showCity: false, showLinks: false });
    expect(off.contact.location).toBeUndefined();
    expect(off.contact.linkedin).toBeUndefined();
    expect(off.contact.website).toBeUndefined();
    expect(off.projects?.[0].link).toBeUndefined();
    const on = sharedResume(resumeData(), { showCity: true, showLinks: true });
    expect(on.contact.location).toBe("Pune, India");
    expect(on.contact.linkedin).toBe("https://linkedin.com/in/asha");
    expect(on.projects?.[0].link).toBe("https://github.com/asha/dash");
  });

  it("never puts a link in the download, even when links are ticked", () => {
    const d = sharedResume(resumeData(), { showCity: true, showLinks: true, forDownload: true });
    expect(d.contact.linkedin).toBeUndefined();
    expect(d.contact.website).toBeUndefined();
    expect(d.projects?.[0].link).toBeUndefined();
    expect(d.contact.location).toBe("Pune, India");
  });

  it("leaves out a field it was not told about", () => {
    const data = { ...resumeData(), futureField: "keep out of profiles" } as unknown as ResumeData;
    expect(JSON.stringify(sharedResume(data, { showCity: true, showLinks: true }))).not.toContain("keep out");
  });
});

describe("making and changing a profile", () => {
  it("makes the address at random, at least 12 characters, and nothing in it comes from the name", async () => {
    const m = await member();
    const out = await save(m.id, { headline: "  Data analyst  " });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.created).toBe(true);
    expect(out.profile.slug).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(out.profile.slug.toLowerCase()).not.toContain("asha");
    expect(out.profile.headline).toBe("Data analyst");
    expect(out.profile.resume_id).toBe(m.resumeId);
    expect(out.profile.visible_from?.toISOString()).toBe(NOON.toISOString());
    expect(new Set(Array.from({ length: 200 }, newSlug)).size).toBe(200);
  });

  it("needs a resume of the member's own, never a tailored copy or someone else's", async () => {
    const none = await member({ resume: false });
    expect(await save(none.id, {})).toEqual({ ok: false, error: "no_resume" });
    const a = await member();
    const b = await member();
    expect(await save(a.id, { resumeId: b.resumeId! })).toEqual({ ok: false, error: "bad_resume" });
    const copy = randomUUID();
    await pool.query("INSERT INTO resumes (id, user_id, title, data, parent_id) VALUES ($1,$2,'Copy','{}'::jsonb,$3)", [copy, a.id, a.resumeId]);
    expect(await save(a.id, { resumeId: copy })).toEqual({ ok: false, error: "bad_resume" });
    expect(await getOwnProfile(a.id)).toMatchObject({ profile: null });
  });

  it("changes only what is sent, and the address never changes", async () => {
    const m = await member();
    const first = await save(m.id, { headline: "One", showCity: true });
    if (!first.ok) throw new Error("save failed");
    const next = await save(m.id, { showLinks: true });
    if (!next.ok) throw new Error("save failed");
    expect(next.created).toBe(false);
    expect(next.profile).toMatchObject({ slug: first.profile.slug, headline: "One", show_city: true, show_links: true });
    const hidden = await save(m.id, { hidden: true });
    if (!hidden.ok) throw new Error("save failed");
    expect(hidden.profile.hidden_at).not.toBeNull();
    const shown = await save(m.id, { hidden: false });
    if (!shown.ok) throw new Error("save failed");
    expect(shown.profile.hidden_at).toBeNull();
  });

  it("two saves at once make one profile", async () => {
    const m = await member();
    await Promise.all([save(m.id, {}), save(m.id, {}), save(m.id, {})]);
    const rows = await pool.query("SELECT 1 FROM member_profiles WHERE user_id = $1", [m.id]);
    expect(rows.rowCount).toBe(1);
  });

  it("hides the profile when its resume is deleted, and removes it with the account", async () => {
    const m = await member();
    await save(m.id, {});
    await pool.query("DELETE FROM resumes WHERE id = $1", [m.resumeId]);
    const own = await getOwnProfile(m.id);
    expect(own.profile?.resume_id).toBeNull();
    expect(own.visibility).toEqual({ visible: false, reason: "no_resume" });
    await pool.query("DELETE FROM users WHERE id = $1", [m.id]);
    expect((await pool.query("SELECT 1 FROM member_profiles WHERE user_id = $1", [m.id])).rowCount).toBe(0);
  });

  it("deleting the page frees nothing for reuse: the address stops working", async () => {
    const m = await member();
    const out = await save(m.id, {});
    if (!out.ok) throw new Error("save failed");
    const viewer = await member();
    expect((await loadProfile(out.profile.slug, viewer.id)).status).toBe("ok");
    expect(await deleteProfile(m.id)).toBe("deleted");
    expect((await loadProfile(out.profile.slug, viewer.id)).status).toBe("not_found");
    expect(await deleteProfile(m.id)).toBe("none");
  });
});

describe("opening a profile", () => {
  it("shows another member the page without any contact detail", async () => {
    const owner = await member();
    const out = await save(owner.id, { headline: "Analyst", showCity: true });
    if (!out.ok) throw new Error("save failed");
    const viewer = await member();
    const got = await loadProfile(out.profile.slug, viewer.id, NOON);
    expect(got.status).toBe("ok");
    if (got.status !== "ok") return;
    expect(got.isOwner).toBe(false);
    expect(got.profile.headline).toBe("Analyst");
    const text = JSON.stringify(got.profile);
    expect(text).not.toContain(SECRET_EMAIL);
    expect(text).not.toContain(SECRET_PHONE);
    expect(text).toContain("Pune, India");
    expect(text).not.toContain("linkedin.com");
  });

  it("answers 'not found' for a hidden, taken down, not-yet-visible or under-18 profile, and shows the owner their own", async () => {
    const owner = await member();
    const out = await save(owner.id, {});
    if (!out.ok) throw new Error("save failed");
    const slug = out.profile.slug;
    const viewer = await member();
    const seen = async (now = NOON) => (await loadProfile(slug, viewer.id, now)).status;

    await save(owner.id, { hidden: true });
    expect(await seen()).toBe("not_found");
    const own = await loadProfile(slug, owner.id, NOON);
    expect(own.status === "ok" && own.isOwner && !own.visibility.visible).toBe(true);
    await save(owner.id, { hidden: false });
    expect(await seen()).toBe("ok");

    await pool.query("UPDATE member_profiles SET visible_from = $2 WHERE user_id = $1", [owner.id, new Date("2026-12-29T00:00:00Z")]);
    expect(await seen()).toBe("not_found");
    expect(await seen(new Date("2026-12-30T00:00:00Z"))).toBe("ok");
    await pool.query("UPDATE member_profiles SET visible_from = $2 WHERE user_id = $1", [owner.id, new Date("2026-12-01T00:00:00Z")]);

    await pool.query("UPDATE users SET birth_date = '2008-12-16' WHERE id = $1", [owner.id]);
    expect(await seen(new Date("2026-12-15T18:29:00Z"))).toBe("not_found");
    expect(await seen(new Date("2026-12-15T18:31:00Z"))).toBe("ok");
    await pool.query("UPDATE users SET birth_date = NULL WHERE id = $1", [owner.id]);

    await setProfileTakedown(owner.id, "admin", true, "test");
    expect(await seen()).toBe("not_found");
  });

  it("does not look up an address that cannot be one", async () => {
    const v = await member();
    for (const bad of ["", "short", "../etc/passwd-padding", "a b c d e f g h i j k l m", "x".repeat(200)]) {
      expect((await loadProfile(bad, v.id)).status, bad).toBe("not_found");
    }
  });

  it("gives the download no link and no contact detail", async () => {
    const owner = await member();
    const out = await save(owner.id, { showCity: true, showLinks: true });
    if (!out.ok) throw new Error("save failed");
    const viewer = await member();
    const d = await loadProfileForDownload(out.profile.slug, viewer.id, NOON);
    expect(d).not.toBeNull();
    const text = JSON.stringify(d);
    for (const secret of [SECRET_EMAIL, SECRET_PHONE, "linkedin.com", "asha.example.com", "github.com"]) expect(text, secret).not.toContain(secret);
    await save(owner.id, { hidden: true });
    expect(await loadProfileForDownload(out.profile.slug, viewer.id, NOON)).toBeNull();
  });
});

describe("reports and takedown", () => {
  async function profileWithReport() {
    const owner = await member();
    const out = await save(owner.id, {});
    if (!out.ok) throw new Error("save failed");
    const reporter = await member();
    const ok = await createProfileReport({ slug: out.profile.slug, reporterId: reporter.id, reporterEmail: reporter.email, reason: "private_info", details: "Shows a phone number" });
    return { owner, reporter, slug: out.profile.slug, ok };
  }

  it("records a report with one of the five reasons", async () => {
    const { owner, ok } = await profileWithReport();
    expect(ok).toBe(true);
    const rows = (await listProfileReports("open")).filter((r) => r.profile_user_id === owner.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ reason: "private_info", details: "Shows a phone number", status: "open" });
    await expect(pool.query("INSERT INTO member_profile_reports (id, profile_user_id, reason, reporter_email) VALUES ($1,$2,'rude','a@b.c')", [randomUUID(), owner.id])).rejects.toThrow(/reason_check/);
    await expect(pool.query("INSERT INTO member_profile_reports (id, profile_user_id, reason, reporter_email, status) VALUES ($1,$2,'spam','a@b.c','closed')", [randomUUID(), owner.id])).rejects.toThrow(/status_check/);
  });

  it("refuses a report about your own profile or an unknown address", async () => {
    const owner = await member();
    const out = await save(owner.id, {});
    if (!out.ok) throw new Error("save failed");
    expect(await createProfileReport({ slug: out.profile.slug, reporterId: owner.id, reporterEmail: owner.email, reason: "spam", details: "" })).toBe(false);
    expect(await createProfileReport({ slug: "doesnotexist1234", reporterId: owner.id, reporterEmail: owner.email, reason: "spam", details: "" })).toBe(false);
  });

  it("a takedown hides the profile, marks its open reports actioned, and restoring brings it back", async () => {
    const { owner, slug } = await profileWithReport();
    expect(await setProfileTakedown(owner.id, "admin-1", true, "Phone number in summary")).toBe(true);
    const viewer = await member();
    expect((await loadProfile(slug, viewer.id)).status).toBe("not_found");
    const rows = (await listProfileReports()).filter((r) => r.profile_user_id === owner.id);
    expect(rows[0]).toMatchObject({ status: "actioned", handled_by: "admin-1", disabled_reason: "Phone number in summary" });
    expect(await setProfileTakedown(owner.id, "admin-1", false, "")).toBe(true);
    expect((await loadProfile(slug, viewer.id)).status).toBe("ok");
    expect(await setProfileTakedown(randomUUID(), "admin-1", true, "x")).toBe(false);
  });

  it("dismissing a report leaves the profile up, and only once", async () => {
    const { owner, slug } = await profileWithReport();
    const id = (await listProfileReports("open")).find((r) => r.profile_user_id === owner.id)!.id;
    expect(await dismissProfileReport(id, "admin-1")).toBe(true);
    expect(await dismissProfileReport(id, "admin-1")).toBe(false);
    const viewer = await member();
    expect((await loadProfile(slug, viewer.id)).status).toBe("ok");
  });

  it("keeps a report after the member's account is deleted", async () => {
    const { owner } = await profileWithReport();
    await pool.query("DELETE FROM users WHERE id = $1", [owner.id]);
    const rows = (await listProfileReports()).filter((r) => r.profile_user_id === owner.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].owner_email).toBeNull();
  });
});

describe("the API routes", () => {
  const json = (body: unknown, method = "POST") => new Request("http://x", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  it("/api/member-profile: sign-in, validation, create, hide, delete", async () => {
    const route = await import("@/app/api/member-profile/route");
    expect((await route.GET()).status).toBe(401);
    expect((await route.PUT(json({}, "PUT"))).status).toBe(401);
    const m = await member();
    expect((await route.PUT(json({ hidden: "yes" }, "PUT"))).status).toBe(400);
    expect((await route.PUT(json({ slug: "mine" }, "PUT"))).status).toBe(400); // the address cannot be chosen
    const none = await (await route.GET()).json();
    expect(none).toMatchObject({ exists: false, slug: null });
    expect(none.resumes).toHaveLength(1);
    const created = await route.PUT(json({ headline: "Hello" }, "PUT"));
    expect(created.status).toBe(201);
    const body = await created.json();
    expect(body).toMatchObject({ exists: true, headline: "Hello", hidden: false, hiddenReason: null, resumeId: m.resumeId });
    expect(body.slug).toMatch(/^[A-Za-z0-9_-]{16}$/);
    const hidden = await (await route.PUT(json({ hidden: true }, "PUT"))).json();
    expect(hidden).toMatchObject({ hidden: true, hiddenReason: "hidden", slug: body.slug });
    expect((await route.DELETE()).status).toBe(200);
    expect((await (await route.GET()).json()).exists).toBe(false);
  });

  it("/api/member-profile: a member without a resume is told to make one", async () => {
    const route = await import("@/app/api/member-profile/route");
    await member({ resume: false });
    const res = await route.PUT(json({}, "PUT"));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/resume/i);
  });

  it("/api/member-profile/report: needs sign-in, a reason and a real profile", async () => {
    const route = await import("@/app/api/member-profile/report/route");
    const owner = await member();
    const out = await save(owner.id, {});
    if (!out.ok) throw new Error("save failed");
    signedIn = null;
    expect((await route.POST(json({ slug: out.profile.slug, reason: "spam" }))).status).toBe(401);
    await member();
    expect((await route.POST(json({ slug: out.profile.slug, reason: "rude" }))).status).toBe(400);
    // Same answer for an address that does not exist, so the endpoint cannot be used to find real addresses.
    expect((await route.POST(json({ slug: "nothere1234567", reason: "spam" }))).status).toBe(201);
    expect((await pool.query("SELECT count(*)::int AS n FROM member_profile_reports WHERE profile_user_id = $1", [owner.id])).rows[0].n).toBe(0);
    expect((await route.POST(json({ slug: out.profile.slug, reason: "spam", details: "x" }))).status).toBe(201);
    await member({ verified: false });
    expect((await route.POST(json({ slug: out.profile.slug, reason: "spam" }))).status).toBe(403);
  });

  it("/api/admin/profiles: only the admin, with a reason, and every action is audit-logged", async () => {
    const route = await import("@/app/api/admin/profiles/[userId]/route");
    const owner = await member();
    const out = await save(owner.id, {});
    if (!out.ok) throw new Error("save failed");
    const call = (uid: string, body: unknown) => route.POST(json(body), { params: Promise.resolve({ userId: uid }) });
    expect((await call(owner.id, { action: "takedown", reason: "x" })).status).toBe(401); // a member, not the admin
    const admin = await member();
    vi.stubEnv("ADMIN_EMAIL", admin.email);
    expect((await call(owner.id, { action: "takedown" })).status).toBe(400);
    expect((await call(owner.id, { action: "takedown", reason: "   " })).status).toBe(400);
    expect((await call(randomUUID(), { action: "takedown", reason: "x" })).status).toBe(404);
    expect((await call(owner.id, { action: "takedown", reason: "Private info" })).status).toBe(200);
    expect((await call(owner.id, { action: "restore" })).status).toBe(200);
    const log = (await listAdminAuditLog(50)).filter((l) => l.target_user_id === owner.id).map((l) => l.action);
    expect(log).toEqual(expect.arrayContaining(["profile_taken_down", "profile_restored"]));
    vi.unstubAllEnvs();
  });
});

describe("the signed-in-members-only gate", () => {
  it("signed out, unverified and limited viewers are turned away; others pass", async () => {
    const { checkViewer, PROFILE_VIEWS_PER_HOUR } = await import("@/lib/profile-viewer");
    expect((await checkViewer("profile-view")).kind).toBe("signed_out");
    const unverified = await member({ verified: false });
    expect((await checkViewer("profile-view")).kind).toBe("unverified");
    signedIn = { id: unverified.id, email: unverified.email };
    const ok = await member();
    expect(await checkViewer("profile-view")).toMatchObject({ kind: "ok", userId: ok.id });
    for (let i = 1; i < PROFILE_VIEWS_PER_HOUR; i++) await checkViewer("profile-view");
    expect((await checkViewer("profile-view")).kind).toBe("limited");
    // Downloads are counted on their own.
    expect((await checkViewer("profile-download")).kind).toBe("ok");
  });
});

describe("the resume download", () => {
  const get = async (slug: string) => (await import("@/app/api/member-profile/resume/route")).GET(new Request(`http://x/api/member-profile/resume?slug=${slug}`));

  it("turns away signed-out and unverified viewers, and unknown or hidden profiles", async () => {
    const owner = await member();
    const out = await save(owner.id, {});
    if (!out.ok) throw new Error("save failed");
    signedIn = null;
    expect((await get(out.profile.slug)).status).toBe(401);
    await member({ verified: false });
    expect((await get(out.profile.slug)).status).toBe(403);
    await member();
    expect((await get("nothere1234567")).status).toBe(404);
    expect((await get("bad")).status).toBe(404);
    await save(owner.id, { hidden: true });
    expect((await get(out.profile.slug)).status).toBe(404);
  });

  it("returns a PDF with the name but no email, phone or links", { timeout: 60_000 }, async () => {
    const owner = await member();
    const out = await save(owner.id, { showCity: true, showLinks: true });
    if (!out.ok) throw new Error("save failed");
    await member();
    const res = await get(out.profile.slug);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("x-robots-tag")).toMatch(/noindex/);
    const bytes = Buffer.from(await res.arrayBuffer());
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
    const { PDFParse } = await import("pdf-parse");
    const parser = new PDFParse({ data: new Uint8Array(bytes) });
    const text = (await parser.getText()).text;
    await parser.destroy();
    expect(text).toContain("Asha Verma");
    expect(text).toContain("Pune");
    for (const secret of ["example.com", "98765", "linkedin", "github", "1990"]) expect(text, secret).not.toContain(secret);
  });
});

describe("returning after sign-in", () => {
  it("sends a signed-out visitor back to the profile they opened, and nowhere else", () => {
    const slug = newSlug();
    expect(profileContinue(slug)).toBe(`profile:${slug}`);
    expect(afterSignIn(`profile:${slug}`)).toBe(`/p/${slug}`);
    for (const bad of ["profile:", "profile:short", "profile:https://evil.example", "profile:../../admin", `profile:${slug}:x`, "profile:" + "a".repeat(80)]) {
      expect(parseProfileContinue(bad), bad).toBeNull();
      expect(afterSignIn(bad), bad).toBe("/dashboard");
    }
  });
});

describe("migration 0008", () => {
  it("comes after 0007, enforces a unique address, and is safe to run twice", async () => {
    const { MIGRATIONS } = await import("@/lib/migrations");
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("0008_member_profiles")).toBe(ids.indexOf("0007_matching") + 1);
    await pool.query(MIGRATIONS.find((m) => m.id === "0008_member_profiles")!.sql);
    const a = await member();
    const b = await member();
    const slug = newSlug();
    await pool.query("INSERT INTO member_profiles (user_id, slug) VALUES ($1,$2)", [a.id, slug]);
    await expect(pool.query("INSERT INTO member_profiles (user_id, slug) VALUES ($1,$2)", [b.id, slug])).rejects.toThrow(/idx_member_profiles_slug/);
    const row = (await pool.query("SELECT * FROM member_profiles WHERE user_id = $1", [a.id])).rows[0];
    expect(row).toMatchObject({ headline: "", show_city: false, show_links: false, hidden_at: null, disabled_at: null });
  });
});

describe("review fixes", () => {
  const json = (body: unknown) => new Request("http://x", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  it("a profile that was taken down cannot be deleted and made again", async () => {
    const m = await member();
    const out = await save(m.id, {});
    if (!out.ok) throw new Error("save failed");
    const admin = await member();
    expect(await setProfileTakedown(m.id, admin.id, true, "Private info")).toBe(true);
    expect(await deleteProfile(m.id)).toBe("taken_down");
    signedIn = { id: m.id, email: m.email };
    const route = await import("@/app/api/member-profile/route");
    expect((await route.DELETE()).status).toBe(403);
    // The row is still there, still taken down, with the same address.
    const row = (await pool.query("SELECT slug, disabled_at FROM member_profiles WHERE user_id = $1", [m.id])).rows[0];
    expect(row.slug).toBe(out.profile.slug);
    expect(row.disabled_at).not.toBeNull();
    // Saving does not bring it back either.
    await save(m.id, { headline: "again" });
    expect((await pool.query("SELECT disabled_at FROM member_profiles WHERE user_id = $1", [m.id])).rows[0].disabled_at).not.toBeNull();
    // Once an admin restores it, the member may delete it.
    await setProfileTakedown(m.id, admin.id, false, "");
    expect(await deleteProfile(m.id)).toBe("deleted");
  });

  it("a profile cannot be made before the date of birth is given", async () => {
    const m = await member({ birthDate: null });
    expect(await save(m.id, {})).toEqual({ ok: false, error: "birth_date_needed" });
    expect((await pool.query("SELECT 1 FROM member_profiles WHERE user_id = $1", [m.id])).rowCount).toBe(0);
    signedIn = { id: m.id, email: m.email };
    const route = await import("@/app/api/member-profile/route");
    const res = await route.PUT(json({}));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/date of birth/i);
    await pool.query("UPDATE users SET birth_date = '1990-01-01' WHERE id = $1", [m.id]);
    expect((await save(m.id, {})).ok).toBe(true);
  });
});
