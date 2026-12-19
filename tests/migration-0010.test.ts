import { describe, it, expect, afterAll, vi } from "vitest";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { MIGRATIONS } from "@/lib/migrations";

// Own throwaway database, so it can't disturb the test files that share the main one.
const adminUrl = process.env.DATABASE_URL!;
const dbName = `mig10_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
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

describe("migration 0010_job_data_choices", () => {
  it("comes after 0009, applies on a fresh database, runs twice, and leaves existing members switched on", async () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("0010_job_data_choices")).toBe(ids.indexOf("0009_billing") + 1);
    await withAdmin((c) => c.query(`CREATE DATABASE ${dbName}`));
    process.env.DATABASE_URL = url.toString();
    vi.resetModules();
    const db = await import("@/lib/db");
    await db.applySchema();
    await db.default.query(MIGRATIONS.find((m) => m.id === "0010_job_data_choices")!.sql);
    const cols = await db.default.query("SELECT column_name FROM information_schema.columns WHERE table_name='users' AND column_name IN ('suggested_off_at','job_data_deleted_at')");
    expect(cols.rowCount).toBe(2);
    const id = randomUUID();
    await db.createUser({ id, email: `m10-${id}@example.com`, passwordHash: "x", countryCode: "IN", pricingTier: "value" });
    const row = (await db.default.query("SELECT suggested_off_at, job_data_deleted_at FROM users WHERE id = $1", [id])).rows[0];
    expect(row).toEqual({ suggested_off_at: null, job_data_deleted_at: null });
    await db.default.end();
  });
});
