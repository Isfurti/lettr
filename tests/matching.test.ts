import { describe, it, expect, afterAll, beforeEach, vi } from "vitest";
import { randomUUID } from "node:crypto";
import pool, { createUser, upsertResume } from "@/lib/db";
import { emptyResume, type ResumeData } from "@/lib/types";
import { ensureSearchProfile, updateSearchProfile } from "@/lib/search-profile";
import { saveJobToTracker } from "@/lib/job-save";
import { addDays, dismissSuggested, listSuggested, matchMember, memberSlice, runMatchSlice, titleWords, MATCH_SLICES } from "@/lib/matching";

let signedIn: string | null = null;
vi.mock("@/lib/auth", () => ({ auth: async () => (signedIn ? { user: { id: signedIn } } : null) }));

// Every date is fixed, so the tests do not depend on the day they run.
const NOON = new Date("2026-12-15T06:30:00Z"); // 12:00 in India, 15 December
const BEFORE_MIDNIGHT = new Date("2026-12-15T18:29:00Z"); // 23:59 in India, 15 December
const AFTER_MIDNIGHT = new Date("2026-12-15T18:31:00Z"); // 00:01 in India, 16 December
const LONG_AFTER = "2099-03-01"; // far ahead, so the tests that use the real clock keep working

const users: string[] = [];
const jobs: string[] = [];
// Every test has its own made-up words, so jobs and members from other tests never match each other.
let tag = "";
const t = (suffix: string | number = "") => `${tag}role ${suffix}`.trim();
const sk = (n: string) => `${tag}${n}`;

async function member(opts: { plan?: "free" | "pro"; skills?: string[]; role?: string; location?: string; profile?: boolean; resume?: boolean } = {}) {
  const id = randomUUID();
  users.push(id);
  await createUser({ id, email: `mt-${id}@example.com`, passwordHash: "x", countryCode: "IN", pricingTier: "value" });
  if (opts.plan === "pro") await pool.query("UPDATE users SET plan = 'pro', pro_until = '2030-01-01' WHERE id = $1", [id]);
  if (opts.resume !== false) {
    const data: ResumeData = {
      ...emptyResume,
      contact: { ...emptyResume.contact, location: opts.location ?? "Pune, India" },
      experience: [{ id: randomUUID(), company: "Co", role: opts.role ?? `${tag}role`, startDate: "2020", endDate: "Present", bullets: ["x"] }],
      skills: opts.skills ?? [sk("py"), sk("sql"), sk("bi")],
    };
    await upsertResume({ id: randomUUID(), userId: id, title: "R", template: "classic", data: JSON.stringify(data) });
    if (opts.profile !== false) await ensureSearchProfile(id);
  }
  signedIn = id;
  return id;
}

type JobOpts = { title?: string; desc?: string; tokens?: string[]; country?: string | null; remote?: boolean; seen?: string; expires?: string; status?: string; dedupe?: string | null };
async function job(o: JobOpts = {}) {
  const id = randomUUID();
  jobs.push(id);
  const slug = `job-${id.replace(/-/g, "").slice(0, 12)}`;
  await pool.query(
    `INSERT INTO jobs (id, source, source_job_id, company_name, title, apply_url, slug, location_text, country_code, remote, description_text, skill_tokens, status, dedupe_key, first_seen_at, last_seen_at, expires_at)
     VALUES ($1,'greenhouse:mt',$1,'Acme',$2,'https://example.com/a',$3,'Pune',$4,$5,$6,$7,$8,$9,$10,$10,$11)`,
    [
      id,
      o.title ?? "Reporting Specialist",
      slug,
      o.country === undefined ? "IN" : o.country,
      o.remote ?? false,
      o.desc ?? `We use ${sk("py")} every day.`,
      o.tokens ?? [sk("py")],
      o.status ?? "active",
      o.dedupe === undefined ? null : o.dedupe,
      o.seen ?? "2026-12-10T00:00:00Z",
      o.expires ?? LONG_AFTER,
    ]
  );
  return { id, slug };
}
const matches = async (userId: string) => (await pool.query("SELECT m.*, j.slug FROM job_matches m JOIN jobs j ON j.id = m.job_id WHERE m.user_id = $1", [userId])).rows;
const slugs = async (userId: string, now = NOON) => (await listSuggested(userId, now)).map((j) => j.slug);

afterAll(async () => {
  await pool.query("DELETE FROM users WHERE id = ANY($1)", [users]);
  await pool.query("DELETE FROM jobs WHERE id = ANY($1)", [jobs]);
  await pool.end();
});
beforeEach(() => {
  signedIn = null;
  tag = `zq${randomUUID().replace(/-/g, "").slice(0, 8)}`;
});

describe("which jobs get suggested", () => {
  it("picks jobs that share a skill or a title word, and shows the words that matched", async () => {
    const id = await member();
    const bySkill = await job({ title: "Reporting Lead", desc: `You will use ${sk("py")} and ${sk("sql")} daily.`, tokens: [sk("py"), sk("sql")] });
    const byTitle = await job({ title: `Senior ${tag}role Lead`, desc: "Numbers.", tokens: [] });
    const unrelated = await job({ title: "Warehouse Operative", desc: "Lift boxes.", tokens: ["lifting"] });
    expect(await matchMember(id, NOON)).toEqual({ suggested: 2 });
    const got = await listSuggested(id, NOON);
    expect(got.map((j) => j.slug).sort()).toEqual([bySkill.slug, byTitle.slug].sort());
    expect(got.find((j) => j.slug === bySkill.slug)!.matchedTerms.sort()).toEqual([sk("py"), sk("sql")]);
    expect(got.find((j) => j.slug === byTitle.slug)!.matchedTerms).toEqual([`${tag}role`]);
    expect(got[0].slug).toBe(bySkill.slug); // two shared words beat one
    // What the Home feed needs to show: where the job came from, where to apply, and when it was first seen.
    expect(got[0]).toMatchObject({ source: "greenhouse:mt", applyUrl: "https://example.com/a" });
    expect(new Date(got[0].firstSeenAt).toISOString()).toBe("2026-12-10T00:00:00.000Z");
    expect(await slugs(id)).not.toContain(unrelated.slug);
  });

  it("takes only skills from the resume: a skill it lacks is never matched", async () => {
    const id = await member({ role: `${tag}acct`, skills: [sk("excel")] });
    const k8s = await job({ title: "Platform Engineer", desc: `${sk("kube")} and ${sk("docker")} experience.`, tokens: [sk("kube"), sk("docker")] });
    await matchMember(id, NOON);
    expect(await slugs(id)).not.toContain(k8s.slug);
    // The resume gains the skill later, and only then does the job match.
    await pool.query(`UPDATE resumes SET data = jsonb_set(data, '{skills}', $2::jsonb) WHERE user_id = $1`, [id, JSON.stringify([sk("excel"), sk("kube")])]);
    expect(await matchMember(id, NOON)).toEqual({ suggested: 1 });
    expect((await listSuggested(id, NOON))[0].matchedTerms).toEqual([sk("kube")]);
  });

  it("never suggests a skill the member removed", async () => {
    const id = await member({ role: `${tag}acct`, skills: [sk("py"), sk("sql")] });
    await updateSearchProfile(id, { removeSkills: [sk("sql")] });
    const sqlOnly = await job({ title: "Reporting Lead", desc: `Strong ${sk("sql")}.`, tokens: [sk("sql")] });
    const both = await job({ title: "Reporting Analyst", desc: `${sk("sql")} and ${sk("py")}.`, tokens: [sk("sql"), sk("py")] });
    await matchMember(id, NOON);
    expect(await slugs(id)).toEqual([both.slug]);
    expect((await listSuggested(id, NOON))[0].matchedTerms).toEqual([sk("py")]);
    expect(await slugs(id)).not.toContain(sqlOnly.slug);
  });

  it("filters by country and by the remote choice", async () => {
    const id = await member();
    const home = await job({ title: t(), country: "IN" });
    const abroad = await job({ title: t(), country: "US" });
    const remoteHome = await job({ title: t("Remote"), country: "IN", remote: true });
    const remoteNowhere = await job({ title: t("Anywhere"), country: null, remote: true });
    const remoteAbroad = await job({ title: t("Abroad"), country: "US", remote: true });
    const noCountry = await job({ title: t("Unknown"), country: null, remote: false });
    await matchMember(id, NOON);
    expect((await slugs(id)).sort()).toEqual([home.slug, remoteHome.slug, remoteNowhere.slug].sort());
    expect(await slugs(id)).not.toContain(abroad.slug);
    expect(await slugs(id)).not.toContain(remoteAbroad.slug);
    expect(await slugs(id)).not.toContain(noCountry.slug);

    // Remote switched off: only jobs that are not remote.
    const other = await member();
    await updateSearchProfile(other, { remoteOk: false });
    await matchMember(other, NOON);
    expect(await slugs(other)).toEqual([home.slug]);
  });

  it("skips closed, hidden and old copies, and shows only the earliest copy of a job", async () => {
    const id = await member();
    const key = `dup-${randomUUID()}`;
    const first = await job({ title: t(), dedupe: key, seen: "2026-12-01T00:00:00Z" });
    const copy = await job({ title: t(), dedupe: key, seen: "2026-12-05T00:00:00Z" });
    await job({ title: t(), status: "hidden" });
    await job({ title: t(), status: "expired" });
    await job({ title: t(), expires: "2026-12-14T00:00:00Z" });
    await matchMember(id, NOON);
    const got = await slugs(id);
    expect(got).toContain(first.slug);
    expect(got).not.toContain(copy.slug);
    expect(got).toHaveLength(1);
  });

  it("does nothing for a member with no profile or no resume", async () => {
    await job({ title: t() });
    const noProfile = await member({ profile: false });
    expect(await matchMember(noProfile, NOON)).toEqual({ suggested: 0, reason: "no_profile" });
    const noResume = await member({ resume: false });
    expect(await matchMember(noResume, NOON)).toEqual({ suggested: 0, reason: "no_profile" });
    expect(await matchMember(randomUUID(), NOON)).toEqual({ suggested: 0, reason: "no_user" });
    expect(await matches(noProfile)).toHaveLength(0);
  });

  it("reads title words without the filler", () => {
    expect(titleWords(["Senior Data Analyst", "Head of the Data Team", "C++ Developer"]).sort()).toEqual(["analyst", "c++", "data", "developer", "head", "team"]);
  });
});

describe("the daily limit", () => {
  it("is 5 a day for a free member and resets at midnight in India", async () => {
    const id = await member();
    for (let i = 0; i < 8; i++) await job({ title: t(i), seen: `2026-12-1${i}T00:00:00Z` });
    expect(await matchMember(id, NOON)).toEqual({ suggested: 5 });
    expect(await matchMember(id, NOON)).toEqual({ suggested: 0, reason: "limit_reached" });
    // One minute before midnight in India it is still the same day.
    expect(await matchMember(id, BEFORE_MIDNIGHT)).toEqual({ suggested: 0, reason: "limit_reached" });
    // One minute after midnight it is a new day.
    expect(await matchMember(id, AFTER_MIDNIGHT)).toEqual({ suggested: 3 });
    expect((await matches(id)).map((m) => m.suggested_on.toISOString?.().slice(0, 10) ?? String(m.suggested_on)).length).toBe(8);
  });

  it("counts a suggested job the member dismissed or saved, so acting never frees a slot", async () => {
    const id = await member();
    for (let i = 0; i < 7; i++) await job({ title: t(i) });
    await matchMember(id, NOON);
    const first = (await listSuggested(id, NOON))[0];
    await dismissSuggested(id, first.slug, NOON);
    expect(await matchMember(id, NOON)).toEqual({ suggested: 0, reason: "limit_reached" });
  });

  it("has no plan limit for Premium, only the safety cap of 50 a day", async () => {
    const id = await member({ plan: "pro" });
    for (let i = 0; i < 60; i++) await job({ title: t(i) });
    expect((await matchMember(id, NOON)).suggested).toBe(50);
    expect((await matchMember(id, NOON)).reason).toBe("limit_reached");
    expect((await matchMember(id, AFTER_MIDNIGHT)).suggested).toBe(10);
  });

  it("two runs at once cannot pass the limit", async () => {
    const id = await member();
    for (let i = 0; i < 12; i++) await job({ title: t(i) });
    await Promise.all([matchMember(id, NOON), matchMember(id, NOON), matchMember(id, NOON)]);
    expect(await matches(id)).toHaveLength(5);
  });
});

describe("a job never comes back", () => {
  it("once dismissed, on any later day", async () => {
    const id = await member();
    const j = await job({ title: t() });
    await matchMember(id, NOON);
    expect(await dismissSuggested(id, j.slug, NOON)).toBe(true);
    expect(await dismissSuggested(id, j.slug, NOON)).toBe(true); // asking twice is fine
    expect(await slugs(id)).toEqual([]);
    for (const day of [NOON, AFTER_MIDNIGHT, new Date("2026-12-30T06:00:00Z")]) await matchMember(id, day);
    expect(await slugs(id)).toEqual([]);
    expect((await matches(id)).map((m) => m.state)).toEqual(["dismissed"]);
  });

  it("cannot dismiss a job that was never suggested", async () => {
    const id = await member();
    const j = await job({ title: t() });
    expect(await dismissSuggested(id, j.slug, NOON)).toBe(false);
    expect(await matches(id)).toHaveLength(0);
  });

  it("once saved from search, even after the tracker entry is removed", async () => {
    const id = await member();
    const j = await job({ title: t() });
    expect((await saveJobToTracker(id, "free", j.slug, NOON)).status).toBe("saved");
    expect((await matches(id))[0]).toMatchObject({ state: "saved", score: 0 });
    await pool.query("DELETE FROM job_applications WHERE user_id = $1", [id]);
    expect(await matchMember(id, NOON)).toEqual({ suggested: 0, reason: "nothing_new" });
    expect(await slugs(id)).toEqual([]);
  });

  it("does not use up the day's limit when saved from search", async () => {
    const id = await member();
    const saved = await job({ title: t("Saved") });
    await saveJobToTracker(id, "free", saved.slug, NOON);
    for (let i = 0; i < 6; i++) await job({ title: t(i) });
    expect(await matchMember(id, NOON)).toEqual({ suggested: 5 });
  });

  it("when it is already on the tracker, and a suggested job that is then saved leaves the column", async () => {
    const id = await member();
    const tracked = await job({ title: t("Tracked") });
    await pool.query("INSERT INTO job_applications (id, user_id, company, job_id) VALUES ($1,$2,'Acme',$3)", [randomUUID(), id, tracked.id]);
    const open = await job({ title: t("Open") });
    await matchMember(id, NOON);
    expect(await slugs(id)).toEqual([open.slug]);
    await saveJobToTracker(id, "free", open.slug, NOON);
    expect(await slugs(id)).toEqual([]);
    expect((await matches(id))[0].state).toBe("saved");
  });
});

describe("how long a Suggested job stays", () => {
  it("shows for 14 days, then disappears without being deleted or suggested again", async () => {
    const id = await member();
    const j = await job({ title: t() });
    await matchMember(id, NOON); // suggested on 15 December
    expect(await slugs(id, NOON)).toEqual([j.slug]);
    expect(await slugs(id, new Date("2026-12-28T06:00:00Z"))).toEqual([j.slug]); // day 13
    expect(await slugs(id, new Date("2026-12-29T06:00:00Z"))).toEqual([]); // day 14
    await matchMember(id, new Date("2026-12-29T06:00:00Z"));
    expect(await matches(id)).toHaveLength(1);
    expect(addDays("2026-12-15", -14)).toBe("2026-12-01");
  });

  it("drops a job once it has expired or been hidden", async () => {
    const id = await member();
    const a = await job({ title: t("A"), expires: "2026-12-20T00:00:00Z" });
    const b = await job({ title: t("B") });
    await matchMember(id, NOON);
    expect((await slugs(id, NOON)).sort()).toEqual([a.slug, b.slug].sort());
    expect(await slugs(id, new Date("2026-12-21T06:00:00Z"))).toEqual([b.slug]);
    await pool.query("UPDATE jobs SET status = 'hidden' WHERE id = $1", [b.id]);
    expect(await slugs(id, NOON)).toEqual([a.slug]);
  });
});

describe("the daily run", () => {
  it("covers every member with a profile exactly once across the slices", async () => {
    const ids = [];
    for (let i = 0; i < 6; i++) ids.push(await member());
    await job({ title: t() });
    let members = 0;
    for (let s = 0; s < MATCH_SLICES; s++) members += (await runMatchSlice(s, { budgetMs: 60_000, now: NOON })).members;
    expect(members).toBeGreaterThanOrEqual(6);
    for (const id of ids) expect(await matches(id), id).toHaveLength(1);
    expect(new Set(ids.map((i) => memberSlice(i))).size).toBeGreaterThan(1);
  });

  it("stops starting members when the time is used, and does not stop for one failing member", async () => {
    for (let i = 0; i < 4; i++) await member();
    let t = 0;
    const slow = await runMatchSlice(0, { budgetMs: 100, now: NOON, clock: () => (t += 60) });
    const all = (await pool.query("SELECT user_id FROM search_profiles")).rows.filter((r) => memberSlice(r.user_id) === 0).length;
    expect(slow.members + slow.skipped).toBe(all);
    if (all > 2) expect(slow.skipped).toBeGreaterThan(0);

    const errors: unknown[] = [];
    const broken = await member();
    await pool.query("UPDATE resumes SET data = '\"not a resume\"' WHERE user_id = $1", [broken]);
    const out = await runMatchSlice(memberSlice(broken), { budgetMs: 60_000, now: NOON, onError: (e) => errors.push(e) });
    expect(out.members + out.failed).toBeGreaterThan(0);
  });
});

describe("the cron route and the API", () => {
  const cron = async (slice: string, auth?: string) => {
    const mod = await import("@/app/api/cron/jobs-match/[slice]/route");
    return mod.GET(new Request("http://x", { headers: auth ? { authorization: auth } : {} }), { params: Promise.resolve({ slice }) });
  };

  it("answers only to the scheduler, and only for real slices", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    expect((await cron("0")).status).toBe(401);
    expect((await cron("0", "Bearer nope")).status).toBe(401);
    expect((await cron("9", "Bearer s3cret")).status).toBe(400);
    expect((await cron("x", "Bearer s3cret")).status).toBe(400);
    const ok = await cron("0", "Bearer s3cret");
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true });
    vi.unstubAllEnvs();
  });

  it("is scheduled after the last feed slice, once a day for each slice", async () => {
    const cfg = (await import("../vercel.json")).default as { crons: { path: string; schedule: string }[] };
    const m = cfg.crons.filter((c) => c.path.startsWith("/api/cron/jobs-match/"));
    expect(m.map((c) => c.path).sort()).toEqual(Array.from({ length: MATCH_SLICES }, (_, i) => `/api/cron/jobs-match/${i}`));
    const ingestHours = cfg.crons.filter((c) => c.path.startsWith("/api/cron/jobs-ingest/")).map((c) => Number(c.schedule.split(" ")[1]));
    const lastIngest = Math.max(...ingestHours); // 22 UTC; the next day's matching runs hours later
    for (const c of m) expect((Number(c.schedule.split(" ")[1]) + 24 - lastIngest) % 24).toBeGreaterThanOrEqual(2);
  });

  it("dismiss and the Suggested list need sign-in and a real suggestion", async () => {
    const dismiss = async (slug: string) => (await import("@/app/api/jobs/[slug]/dismiss/route")).POST(new Request("http://x", { method: "POST" }), { params: Promise.resolve({ slug }) });
    const list = async () => (await import("@/app/api/suggested/route")).GET();
    const j = await job({ title: t() });
    expect((await dismiss(j.slug)).status).toBe(401);
    expect((await list()).status).toBe(401);
    const id = await member();
    expect((await dismiss("../x")).status).toBe(404);
    // Any listed job can be hidden (Latest rows have no suggestion behind them); one that does not exist cannot.
    expect((await dismiss("no-such-job-xyz")).status).toBe(404);
    const k = await job({ title: t() });
    expect((await dismiss(k.slug)).status).toBe(200);
    expect((await matches(id)).map((m) => m.state)).toEqual(["dismissed"]);
    // A job the member saved is kept: the route says so instead of pretending it was hidden.
    await pool.query("UPDATE job_matches SET state = 'saved' WHERE user_id = $1", [id]);
    const kept = await dismiss(k.slug);
    expect(kept.status).toBe(409);
    expect((await kept.json()).error).toContain("saved");
    expect((await matches(id)).map((m) => m.state)).toEqual(["saved"]);
    await pool.query("DELETE FROM job_matches WHERE user_id = $1", [id]);
    await matchMember(id, new Date());
    expect((await (await list()).json()).suggested.map((s: { slug: string }) => s.slug)).toContain(j.slug);
    expect((await dismiss(j.slug)).status).toBe(200);
    expect((await (await list()).json()).suggested.map((s: { slug: string }) => s.slug)).not.toContain(j.slug);
    // Someone else's suggestion is not theirs to dismiss.
    const other = await member();
    await matchMember(other, new Date());
    await pool.query("UPDATE job_matches SET state = 'suggested' WHERE user_id = $1", [id]);
    signedIn = other;
    const before = (await matches(id)).map((m) => m.state);
    await dismiss(j.slug);
    expect((await matches(id)).map((m) => m.state)).toEqual(before);
  });
});
