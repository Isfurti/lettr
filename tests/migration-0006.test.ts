import { describe, it, expect, afterAll, vi } from "vitest";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { MIGRATIONS } from "@/lib/migrations";

// Own throwaway database, so it can't disturb the test files that share the main one.
const adminUrl = process.env.DATABASE_URL!;
const dbName = `mig6_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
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

describe("migration 0006_birth_date_and_job_link", () => {
  it("comes right after 0005 and applies on a fresh database, twice over", async () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("0006_birth_date_and_job_link")).toBe(ids.indexOf("0005_jobs") + 1);

    await withAdmin((c) => c.query(`CREATE DATABASE ${dbName}`));
    process.env.DATABASE_URL = url.toString();
    vi.resetModules();
    const db = await import("@/lib/db");
    await db.applySchema();
    const applied = await db.default.query("SELECT id FROM schema_migrations");
    expect(applied.rows.map((r) => r.id)).toContain("0006_birth_date_and_job_link");

    // Safe to run again.
    await db.default.query(MIGRATIONS.find((m) => m.id === "0006_birth_date_and_job_link")!.sql);
    await db.default.end();
  });

  it("adds the columns and keeps one tracker row per member and job", async () => {
    vi.resetModules();
    const { default: pool } = await import("@/lib/db");

    const cols = await pool.query(
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE (table_name='users' AND column_name='birth_date') OR (table_name='job_applications' AND column_name IN ('job_id','job_snapshot'))`
    );
    expect(cols.rowCount).toBe(3);

    const userId = randomUUID();
    await pool.query("INSERT INTO users (id, email, password_hash) VALUES ($1, $2, 'x')", [userId, `${userId}@example.com`]);
    const jobId = randomUUID();
    await pool.query(
      `INSERT INTO jobs (id, source, source_job_id, company_name, title, apply_url, slug, expires_at)
       VALUES ($1,'greenhouse:acme','1','Acme','Analyst','https://example.com/1','analyst-acme-0123456789', now() + interval '30 days')`,
      [jobId]
    );
    const add = (id: string, job: string | null) =>
      pool.query("INSERT INTO job_applications (id, user_id, company, job_id, job_snapshot) VALUES ($1,$2,'Acme',$3,$4)", [id, userId, job, JSON.stringify({ title: "Analyst" })]);

    await add(randomUUID(), jobId);
    await expect(add(randomUUID(), jobId)).rejects.toThrow(/idx_job_applications_user_job/);
    // Entries that were never saved from a job are not limited.
    await add(randomUUID(), null);
    await add(randomUUID(), null);

    // The saved copy survives the job being removed.
    await pool.query("DELETE FROM jobs WHERE id = $1", [jobId]);
    const left = await pool.query("SELECT job_id, job_snapshot FROM job_applications WHERE user_id = $1 AND job_snapshot IS NOT NULL ORDER BY created_at", [userId]);
    expect(left.rowCount).toBe(3);
    expect(left.rows.every((r) => r.job_id === null && r.job_snapshot.title === "Analyst")).toBe(true);

    await pool.end();
  });
});
