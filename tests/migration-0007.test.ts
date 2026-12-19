import { describe, it, expect, afterAll, vi } from "vitest";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { MIGRATIONS } from "@/lib/migrations";

// Own throwaway database, so it can't disturb the test files that share the main one.
const adminUrl = process.env.DATABASE_URL!;
const dbName = `mig7_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
const url = new URL(adminUrl);
url.pathname = `/${dbName}`;

async function withAdmin<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: adminUrl });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}
afterAll(async () => {
  await withAdmin((c) => c.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`));
});

describe("migration 0007_matching", () => {
  it("comes right after 0006 and applies on a fresh database, twice over", async () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("0007_matching")).toBe(ids.indexOf("0006_birth_date_and_job_link") + 1);
    await withAdmin((c) => c.query(`CREATE DATABASE ${dbName}`));
    process.env.DATABASE_URL = url.toString();
    vi.resetModules();
    const db = await import("@/lib/db");
    await db.applySchema();
    const t = await db.default.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('search_profiles','job_matches','job_alerts')");
    expect(t.rowCount).toBe(3);
    await db.default.query(MIGRATIONS.find((m) => m.id === "0007_matching")!.sql);
    await db.default.end();
  });

  it("enforces the rules matching relies on", async () => {
    vi.resetModules();
    const { default: pool } = await import("@/lib/db");
    const userId = randomUUID();
    await pool.query("INSERT INTO users (id, email, password_hash) VALUES ($1,$2,'x')", [userId, `${userId}@example.com`]);
    const jobId = randomUUID();
    await pool.query(
      `INSERT INTO jobs (id, source, source_job_id, company_name, title, apply_url, slug, expires_at)
       VALUES ($1,'greenhouse:acme','1','Acme','Analyst','https://example.com/1','analyst-acme-0123456789', now() + interval '30 days')`,
      [jobId]
    );

    // One match row per member and job; state is limited to the three values.
    const match = (state: string) => pool.query("INSERT INTO job_matches (id, user_id, job_id, state) VALUES ($1,$2,$3,$4)", [randomUUID(), userId, jobId, state]);
    await expect(match("liked")).rejects.toThrow(/job_matches_state_check/);
    await match("dismissed");
    await expect(match("suggested")).rejects.toThrow(/job_matches_user_job_key/);

    // Alerts: frequency is limited, and the token hash is unique.
    const alert = (freq: string, hash: string) =>
      pool.query("INSERT INTO job_alerts (id, user_id, query, frequency, unsubscribe_token_hash) VALUES ($1,$2,'{}',$3,$4)", [randomUUID(), userId, freq, hash]);
    await expect(alert("hourly", "h1")).rejects.toThrow(/job_alerts_frequency_check/);
    await alert("weekly", "h1");
    await expect(alert("daily", "h1")).rejects.toThrow(/job_alerts_token_key/);

    // A new profile starts empty, remote on, with no consent.
    await pool.query("INSERT INTO search_profiles (user_id) VALUES ($1)", [userId]);
    const sp = (await pool.query("SELECT * FROM search_profiles WHERE user_id = $1", [userId])).rows[0];
    expect(sp).toMatchObject({ target_titles: [], skills: [], removed_skills: [], remote_ok: true, learning_consent_at: null });

    // Deleting the job removes the match; deleting the member removes everything else.
    await pool.query("DELETE FROM jobs WHERE id = $1", [jobId]);
    expect((await pool.query("SELECT 1 FROM job_matches WHERE user_id = $1", [userId])).rowCount).toBe(0);
    await pool.query("DELETE FROM users WHERE id = $1", [userId]);
    for (const t of ["search_profiles", "job_alerts"]) expect((await pool.query(`SELECT 1 FROM ${t} WHERE user_id = $1`, [userId])).rowCount, t).toBe(0);
    await pool.end();
  });
});
