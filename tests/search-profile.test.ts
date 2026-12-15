import { describe, it, expect, afterAll, beforeEach, vi } from "vitest";
import { randomUUID } from "node:crypto";
import pool, { createUser, upsertResume, deleteUserAccount } from "@/lib/db";
import { emptyResume, type ResumeData } from "@/lib/types";
import { deriveFromResume, skillsFromResume, uniqueText, ensureSearchProfile, syncSkillsFromResume, updateSearchProfile, getSearchProfile } from "@/lib/search-profile";

let signedIn: string | null = null;
vi.mock("@/lib/auth", () => ({ auth: async () => (signedIn ? { user: { id: signedIn } } : null) }));

const users: string[] = [];
async function member(country = "IN") {
  const id = randomUUID();
  users.push(id);
  await createUser({ id, email: `sp-${id}@example.com`, passwordHash: "x", countryCode: country, pricingTier: "value" });
  signedIn = id;
  return id;
}
const exp = (role: string) => ({ id: randomUUID(), company: "Co", role, startDate: "2020", endDate: "Present", bullets: ["Did things"] });
const resume = (over: Partial<ResumeData> = {}): ResumeData => ({
  ...emptyResume,
  contact: { ...emptyResume.contact, location: "Bengaluru, India" },
  experience: [exp("Senior Data Analyst"), exp("Data Analyst"), exp("Analyst")],
  skills: ["Python", "SQL", "Power BI", "C++"],
  ...over,
});
async function saveResume(userId: string, data: ResumeData, extra: { id?: string; parent?: string } = {}) {
  const id = extra.id ?? randomUUID();
  await upsertResume({ id, userId, title: "R", template: "classic", data: JSON.stringify(data) });
  if (extra.parent) await pool.query("UPDATE resumes SET parent_id = $2, version_name = 'v' WHERE id = $1", [id, extra.parent]);
  return id;
}

afterAll(async () => {
  await pool.query("DELETE FROM users WHERE id = ANY($1)", [users]);
  await pool.end();
});
beforeEach(() => {
  signedIn = null;
});

describe("reading a resume", () => {
  it("takes titles, skills, place and country from the resume only", () => {
    const d = deriveFromResume(resume(), "US");
    expect(d).toEqual({
      targetTitles: ["Senior Data Analyst", "Data Analyst", "Analyst"],
      skills: ["Python", "SQL", "Power BI", "C++"],
      locations: ["Bengaluru, India"],
      countryCode: "IN",
      remoteOk: true,
    });
  });

  it("falls back to the member's country when the resume place says nothing", () => {
    expect(deriveFromResume(resume({ contact: { ...emptyResume.contact, location: "" } }), "GB").countryCode).toBe("GB");
    expect(deriveFromResume(resume({ contact: { ...emptyResume.contact, location: "" } }), null).countryCode).toBeNull();
    expect(deriveFromResume(resume({ contact: { ...emptyResume.contact, location: "" } }), "not a code").countryCode).toBeNull();
  });

  it("trims, drops blanks and repeats (ignoring case), and caps the lists", () => {
    expect(uniqueText(["  Python ", "python", "", "   ", "SQL", 5, null], 10)).toEqual(["Python", "SQL"]);
    expect(uniqueText(Array.from({ length: 100 }, (_, i) => `s${i}`), 60)).toHaveLength(60);
    expect(uniqueText(["x".repeat(500)], 5)[0]).toHaveLength(100);
    expect(uniqueText(["😀".repeat(150)], 5)[0]!.length).toBe(200); // cut by whole characters, not in half
  });

  it("never lists a skill the resume lacks, and leaves out the ones the member removed", () => {
    const r = resume({ skills: ["Python", "SQL", "python"] });
    expect(skillsFromResume(r, [])).toEqual(["Python", "SQL"]);
    expect(skillsFromResume(r, ["python"])).toEqual(["SQL"]);
    expect(skillsFromResume(r, ["Kubernetes"])).toEqual(["Python", "SQL"]);
  });
});

describe("the stored profile", () => {
  it("is built once from the main resume, not from a tailored version", async () => {
    const id = await member();
    expect(await ensureSearchProfile(id)).toBeNull(); // no resume yet, nothing stored
    expect(await getSearchProfile(id)).toBeNull();

    const main = await saveResume(id, resume());
    await saveResume(id, resume({ skills: ["Python", "Rust"] }), { parent: main });
    const p = await ensureSearchProfile(id);
    expect(p).toMatchObject({ skills: ["Python", "SQL", "Power BI", "C++"], sourceResumeId: main, remoteOk: true, removedSkills: [] });

    // A second call returns the same profile and does not rebuild it.
    await saveResume(id, resume({ skills: ["Go"] }), { id: main });
    expect((await ensureSearchProfile(id))!.skills).toEqual(["Python", "SQL", "Power BI", "C++"]);
  });

  it("lets a skill be removed, and never brings it back", async () => {
    const id = await member();
    const main = await saveResume(id, resume());
    await ensureSearchProfile(id);
    const after = await updateSearchProfile(id, { removeSkills: ["sql", "POWER BI", "Not Listed"] });
    expect(after!.skills).toEqual(["Python", "C++"]);
    expect(after!.removedSkills.sort()).toEqual(["power bi", "sql"]);

    // The resume still lists SQL, and gains a new skill; the removed one stays out.
    await saveResume(id, resume({ skills: ["Python", "SQL", "Power BI", "C++", "Tableau"] }), { id: main });
    expect((await syncSkillsFromResume(id))!.skills).toEqual(["Python", "C++", "Tableau"]);
  });

  it("drops a skill once the resume no longer lists it, and never adds one by hand", async () => {
    const id = await member();
    const main = await saveResume(id, resume());
    await ensureSearchProfile(id);
    await saveResume(id, resume({ skills: ["Python"] }), { id: main });
    expect((await syncSkillsFromResume(id))!.skills).toEqual(["Python"]);
    // Titles and places the member set are left alone by a sync.
    await updateSearchProfile(id, { targetTitles: ["Head of Data"] });
    expect((await syncSkillsFromResume(id))!.targetTitles).toEqual(["Head of Data"]);
  });

  it("edits titles, places, country and remote, keeping what is not mentioned", async () => {
    const id = await member();
    await saveResume(id, resume());
    await ensureSearchProfile(id);
    const p = await updateSearchProfile(id, { targetTitles: [" Data Lead ", "data lead", "BI Manager"], locations: ["Pune"], countryCode: null, remoteOk: false });
    expect(p).toMatchObject({ targetTitles: ["Data Lead", "BI Manager"], locations: ["Pune"], countryCode: null, remoteOk: false, skills: ["Python", "SQL", "Power BI", "C++"] });
    expect((await updateSearchProfile(id, { remoteOk: true }))!.locations).toEqual(["Pune"]);
  });

  it("has nothing to edit without a profile, and goes with the account", async () => {
    const id = await member();
    expect(await updateSearchProfile(id, { remoteOk: false })).toBeNull();
    await saveResume(id, resume());
    await ensureSearchProfile(id);
    await deleteUserAccount(id);
    expect((await pool.query("SELECT 1 FROM search_profiles WHERE user_id = $1", [id])).rowCount).toBe(0);
  });

  it("sets the source resume to null when that resume is deleted", async () => {
    const id = await member();
    const main = await saveResume(id, resume());
    await ensureSearchProfile(id);
    await pool.query("DELETE FROM resumes WHERE id = $1", [main]);
    expect((await getSearchProfile(id))!.sourceResumeId).toBeNull();
  });
});

describe("/api/search-profile", () => {
  const get = async () => (await import("@/app/api/search-profile/route")).GET();
  const put = async (body: unknown) =>
    (await import("@/app/api/search-profile/route")).PUT(new Request("http://x/api/search-profile", { method: "PUT", body: JSON.stringify(body) }));

  it("needs a signed-in member", async () => {
    expect((await get()).status).toBe(401);
    expect((await put({})).status).toBe(401);
  });

  it("returns null without a resume, then the built profile", async () => {
    const id = await member();
    expect(await (await get()).json()).toEqual({ profile: null });
    expect((await put({ remoteOk: false })).status).toBe(404);
    await saveResume(id, resume());
    const body = await (await get()).json();
    expect(body.profile.skills).toEqual(["Python", "SQL", "Power BI", "C++"]);
  });

  it("removes a skill and refuses to add one or to take unknown fields", async () => {
    const id = await member();
    await saveResume(id, resume());
    await get();
    const ok = await put({ removeSkills: ["SQL"], remoteOk: false });
    expect(ok.status).toBe(200);
    expect((await ok.json()).profile).toMatchObject({ skills: ["Python", "Power BI", "C++"], remoteOk: false });
    for (const bad of [{ skills: ["Rust"] }, { removedSkills: [] }, { countryCode: "india" }, { remoteOk: "yes" }, { targetTitles: "x" }, null]) {
      expect((await put(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await getSearchProfile(id))!.skills).toEqual(["Python", "Power BI", "C++"]);
  });

  it("limits how often it can be changed", async () => {
    await member();
    let last = 0;
    for (let i = 0; i < 62; i++) last = (await put({})).status;
    expect(last).toBe(429);
  });
});
