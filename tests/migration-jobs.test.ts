import { describe, it, expect, afterAll, vi } from "vitest";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { MIGRATIONS } from "@/lib/migrations";

// Own throwaway database, so it can't disturb the test files that share the main one.
const adminUrl = process.env.DATABASE_URL!;
const dbName = `jobsmig_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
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

const JOB = {
  source: "greenhouse",
  source_job_id: "1001",
  company_name: "Acme",
  title: "Senior C++ Engineer",
  apply_url: "https://boards.greenhouse.io/acme/jobs/1001",
  slug: "senior-c-engineer-acme-ab12cd",
};

async function insertJob(db: pg.Pool, over: Partial<typeof JOB> & Record<string, unknown> = {}) {
  const j = { ...JOB, ...over };
  return db.query(
    `INSERT INTO jobs (id, source, source_job_id, company_name, title, apply_url, slug, description_text, skill_tokens, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, now() + interval '30 days')`,
    [randomUUID(), j.source, j.source_job_id, j.company_name, j.title, j.apply_url, j.slug, (over.description_text as string) ?? "Build trading systems", (over.skill_tokens as string[]) ?? ["c++", "linux"]]
  );
}

describe("migration 0005_jobs", () => {
  it("runs on an empty database and on top of the current schema", async () => {
    await withAdmin((c) => c.query(`CREATE DATABASE ${dbName}`));
    process.env.DATABASE_URL = url.toString();
    vi.resetModules();
    const db = await import("@/lib/db");
    await db.applySchema();

    const applied = await db.default.query("SELECT id FROM schema_migrations");
    expect(applied.rows.map((r) => r.id)).toContain("0005_jobs");
    const tables = await db.default.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('jobs','job_source_runs')");
    expect(tables.rowCount).toBe(2);

    // Safe to run again: the same SQL on a database that already has the tables.
    const sql = MIGRATIONS.find((m) => m.id === "0005_jobs")!.sql;
    await db.default.query(sql);

    await db.default.end();
  });

  it("enforces the rules the ingestion code relies on", async () => {
    vi.resetModules();
    const db = await import("@/lib/db");
    const pool = db.default;

    await insertJob(pool);

    // One row per (source, source_job_id); the slug is unique too.
    await expect(insertJob(pool, { slug: "other-slug" })).rejects.toThrow(/jobs_source_source_job_id_key/);
    await expect(insertJob(pool, { source_job_id: "1002" })).rejects.toThrow(/jobs_slug_key/);

    // status and display are limited to the documented values.
    await expect(pool.query("UPDATE jobs SET status = 'deleted'")).rejects.toThrow(/jobs_status_check/);
    await expect(pool.query("UPDATE jobs SET display = 'half'")).rejects.toThrow(/jobs_display_check/);

    // Defaults: new rows are active excerpts that are not remote.
    const r = await pool.query("SELECT status, display, remote FROM jobs");
    expect(r.rows[0]).toEqual({ status: "active", display: "excerpt", remote: false });

    // The generated search column matches title words, company and description.
    const hit = async (q: string) => (await pool.query("SELECT 1 FROM jobs WHERE search @@ plainto_tsquery('simple', $1)", [q])).rowCount;
    expect(await hit("engineer")).toBe(1);
    expect(await hit("acme")).toBe(1);
    expect(await hit("trading")).toBe(1);
    expect(await hit("nurse")).toBe(0);

    // skill_tokens keeps symbols the text parser would mangle, and is searchable with @>.
    const sk = await pool.query("SELECT 1 FROM jobs WHERE skill_tokens @> ARRAY['c++']");
    expect(sk.rowCount).toBe(1);

    // Blanking the description (the 7-day clean-up) rebuilds the search column.
    await pool.query("UPDATE jobs SET description_text = NULL");
    expect(await hit("trading")).toBe(0);
    expect(await hit("engineer")).toBe(1);

    await pool.end();
  });

  it("records a source run with counts, and the latest run per source can be read", async () => {
    vi.resetModules();
    const db = await import("@/lib/db");
    const pool = db.default;
    await pool.query("INSERT INTO job_source_runs (source, started_at, finished_at, fetched, inserted) VALUES ('lever', now() - interval '2 days', now() - interval '2 days', 10, 10)");
    await pool.query("INSERT INTO job_source_runs (source, fetched, inserted, updated, removed, error) VALUES ('lever', 12, 1, 9, 0, NULL)");
    const latest = await pool.query("SELECT DISTINCT ON (source) source, fetched FROM job_source_runs ORDER BY source, started_at DESC");
    expect(latest.rows).toEqual([{ source: "lever", fetched: 12 }]);
    await pool.end();
  });
});
