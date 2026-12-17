import { describe, it, expect, afterAll, beforeEach, vi } from "vitest";
import { randomUUID } from "node:crypto";
import pool, { createUser, upsertResume } from "@/lib/db";
import { emptyResume } from "@/lib/types";
import { ensureSearchProfile } from "@/lib/search-profile";
import { matchSkills, prettySkill, yourMatch } from "@/lib/job-match";

let signedIn: string | null = null;
vi.mock("@/lib/auth", () => ({ auth: async () => (signedIn ? { user: { id: signedIn } } : null) }));

const users: string[] = [];
const jobs: string[] = [];
let tag = "";

async function member(skills: string[]) {
  const id = randomUUID();
  users.push(id);
  await createUser({ id, email: `jm-${id}@example.com`, passwordHash: "x", countryCode: "IN", pricingTier: "value" });
  await upsertResume({
    id: randomUUID(), userId: id, title: "R", template: "classic",
    data: JSON.stringify({ ...emptyResume, experience: [{ id: randomUUID(), company: "Co", role: `${tag}role`, startDate: "2020", endDate: "Present", bullets: ["x"] }], skills }),
  });
  await ensureSearchProfile(id);
  return id;
}
async function job(tokens: string[], over: { status?: string; expires?: string } = {}) {
  const id = randomUUID();
  jobs.push(id);
  const slug = `jm-${id.replace(/-/g, "").slice(0, 12)}`;
  await pool.query(
    `INSERT INTO jobs (id, source, source_job_id, company_name, title, apply_url, slug, location_text, country_code, remote, description_text, skill_tokens, status, first_seen_at, last_seen_at, expires_at)
     VALUES ($1,'greenhouse:jm',$1,'Acme','Analyst','https://example.com/a',$2,'Pune','IN',false,'x',$3,$4,now(),now(),$5)`,
    [id, slug, tokens, over.status ?? "active", over.expires ?? "2099-01-01"]
  );
  return slug;
}
const get = async (slug: string) =>
  (await import("@/app/api/jobs/[slug]/match/route")).GET(new Request("http://x"), { params: Promise.resolve({ slug }) });

beforeEach(() => {
  signedIn = null;
  tag = `zq${randomUUID().replace(/-/g, "").slice(0, 8)}`;
});
afterAll(async () => {
  await pool.query("DELETE FROM users WHERE id = ANY($1)", [users]);
  await pool.query("DELETE FROM jobs WHERE id = ANY($1)", [jobs]);
  await pool.end();
});

describe("matchSkills", () => {
  it("counts the job's first five skills that the resume lists, ignoring case, and keeps the member's own spelling", () => {
    const m = matchSkills(["sql", "excel", "power bi", "python", "tableau", "ignored sixth"], ["SQL", "Excel", "Power BI", "Python"]);
    expect(m).toEqual({
      have: 4,
      of: 5,
      skills: [
        { name: "SQL", have: true },
        { name: "Excel", have: true },
        { name: "Power BI", have: true },
        { name: "Python", have: true },
        { name: "Tableau", have: false },
      ],
    });
  });

  it("says nothing when the job names fewer than three skills or the member has none", () => {
    expect(matchSkills(["sql", "excel"], ["SQL"])).toBeNull();
    expect(matchSkills(["sql", "excel", "python"], [])).toBeNull();
  });

  it("reads short skills as acronyms and longer ones as words", () => {
    expect(prettySkill("sql")).toBe("SQL");
    expect(prettySkill("python")).toBe("Python");
  });
});

describe("GET /api/jobs/[slug]/match", () => {
  it("needs sign-in and a well-formed address", async () => {
    const slug = await job([`${tag}a`, `${tag}b`, `${tag}c`]);
    expect((await get(slug)).status).toBe(401);
    signedIn = await member([`${tag}a`]);
    expect((await get("../x")).status).toBe(404);
  });

  it("returns the member's match for a listed job", async () => {
    const [a, b, c] = [`${tag}a`, `${tag}b`, `${tag}c`];
    const slug = await job([a, b, c]);
    signedIn = await member([a, c]);
    const res = await get(slug);
    expect(res.status).toBe(200);
    const { match } = await res.json();
    expect(match.have).toBe(2);
    expect(match.of).toBe(3);
    expect(match.skills.map((s: { have: boolean }) => s.have)).toEqual([true, false, true]);
  });

  it("returns null for a closed job, an unknown job and a member with no skills", async () => {
    const [a, b, c] = [`${tag}a`, `${tag}b`, `${tag}c`];
    const id = await member([a]);
    signedIn = id;
    expect(await yourMatch(id, await job([a, b, c], { status: "expired" }))).toBeNull();
    expect(await yourMatch(id, await job([a, b, c], { expires: "2000-01-01" }))).toBeNull();
    expect(await yourMatch(id, "no-such-job-xyz")).toBeNull();
    const none = await member([]);
    expect(await yourMatch(none, await job([a, b, c]))).toBeNull();
    expect(await (await get(await job([a, b, c]))).json()).toEqual({ match: expect.anything() });
  });
});
