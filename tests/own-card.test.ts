import { describe, it, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import pool, { createApplication, createUser } from "@/lib/db";
import { getOwnCard } from "@/lib/own-card";

const users: string[] = [];
async function member(name: string | null) {
  const id = randomUUID();
  users.push(id);
  await createUser({
    id,
    email: `oc-${id}@example.com`,
    passwordHash: "x",
    emailVerified: true,
    name: name ?? undefined,
  });
  return id;
}
const jobIds: string[] = [];
async function suggest(
  userId: string,
  o: { state?: string; suggestedOn?: string; expires?: string },
) {
  const id = randomUUID();
  jobIds.push(id);
  await pool.query(
    `INSERT INTO jobs (id, source, source_job_id, company_name, title, apply_url, slug, location_text, country_code, remote, description_text, skill_tokens, status, first_seen_at, last_seen_at, expires_at)
     VALUES ($1,'greenhouse:oc',$1,'Acme','Analyst','https://example.com/a',$2,'Pune','IN',false,'text','{}','active','2026-12-10T00:00:00Z','2026-12-10T00:00:00Z',$3)`,
    [id, `oc-${id.replace(/-/g, "").slice(0, 12)}`, o.expires ?? "2099-03-01"],
  );
  await pool.query(
    "INSERT INTO job_matches (id, user_id, job_id, state, suggested_on) VALUES ($1,$2,$3,$4,$5)",
    [
      randomUUID(),
      userId,
      id,
      o.state ?? "suggested",
      o.suggestedOn ?? "2026-12-14",
    ],
  );
}
afterAll(async () => {
  await pool.query("DELETE FROM jobs WHERE id = ANY($1)", [jobIds]);
  for (const id of users)
    await pool.query("DELETE FROM users WHERE id = $1", [id]);
});

describe("getOwnCard", () => {
  it("counts tracker entries by stage and ignores the other stages", async () => {
    const id = await member("Asha Verma");
    for (const status of [
      "saved",
      "saved",
      "applied",
      "interview",
      "offer",
      "rejected",
    ] as const) {
      await createApplication(id, { company: "Acme", role: "Analyst", status });
    }
    const card = await getOwnCard(id);
    expect(card.name).toBe("Asha Verma");
    expect(card.counts).toEqual({
      suggested: 0,
      saved: 2,
      applied: 1,
      interview: 1,
    });
  });
  it("counts only the member's own entries", async () => {
    const a = await member("A");
    const b = await member("B");
    await createApplication(a, {
      company: "Acme",
      role: "Analyst",
      status: "applied",
    });
    expect((await getOwnCard(b)).counts.applied).toBe(0);
  });
  it("falls back to a plain name and zero counts for a member with nothing yet", async () => {
    const id = await member(null);
    const card = await getOwnCard(id);
    expect(card.name).toBe("Lettr member");
    expect(card.headline).toBe("");
    expect(card.counts).toEqual({
      suggested: 0,
      saved: 0,
      applied: 0,
      interview: 0,
    });
  });
  it("counts only current Suggested jobs: not dismissed, expired or older than 14 days", async () => {
    const id = await member("Counter");
    const now = new Date("2026-12-15T06:30:00Z");
    await suggest(id, {});
    await suggest(id, { suggestedOn: "2026-12-02" });
    await suggest(id, { state: "dismissed" });
    await suggest(id, { state: "saved" });
    await suggest(id, { expires: "2026-12-10T00:00:00Z" });
    await suggest(id, { suggestedOn: "2026-11-01" });
    expect((await getOwnCard(id, now)).counts.suggested).toBe(2);
  });
});
