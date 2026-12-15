import { describe, it, expect, beforeEach, afterEach } from "vitest";

const req = (path: string, auth?: string) => new Request(`https://x.test${path}`, { headers: auth ? { authorization: auth } : {} });

describe("job cron routes", () => {
  const saved = process.env.CRON_SECRET;
  beforeEach(() => {
    process.env.CRON_SECRET = "s3cret";
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = saved;
  });

  it("answer 401 without the secret", async () => {
    const ingest = await import("@/app/api/cron/jobs-ingest/route");
    const cleanup = await import("@/app/api/cron/jobs-cleanup/route");
    expect((await ingest.GET(req("/api/cron/jobs-ingest?slice=0"))).status).toBe(401);
    expect((await ingest.GET(req("/api/cron/jobs-ingest?slice=0", "Bearer nope"))).status).toBe(401);
    expect((await cleanup.GET(req("/api/cron/jobs-cleanup"))).status).toBe(401);
  });

  it("answer 401 even when no secret is configured", async () => {
    delete process.env.CRON_SECRET;
    const ingest = await import("@/app/api/cron/jobs-ingest/route");
    expect((await ingest.GET(req("/api/cron/jobs-ingest?slice=0", "Bearer undefined"))).status).toBe(401);
  });

  it("ingest rejects a missing, bad or out-of-range slice and an unknown board", async () => {
    const ingest = await import("@/app/api/cron/jobs-ingest/route");
    for (const q of ["", "?slice=-1", "?slice=6", "?slice=x", "?slice=1.5"]) {
      expect((await ingest.GET(req(`/api/cron/jobs-ingest${q}`, "Bearer s3cret"))).status).toBe(400);
    }
    expect((await ingest.GET(req("/api/cron/jobs-ingest?only=greenhouse:not-in-the-list", "Bearer s3cret"))).status).toBe(404);
  });

  it("each sets its own maximum run time", async () => {
    const ingest = await import("@/app/api/cron/jobs-ingest/route");
    const cleanup = await import("@/app/api/cron/jobs-cleanup/route");
    expect(ingest.maxDuration).toBe(300);
    expect(cleanup.maxDuration).toBeGreaterThan(0);
  });

  it("clean-up runs for the secret holder", async () => {
    const cleanup = await import("@/app/api/cron/jobs-cleanup/route");
    const res = await cleanup.GET(req("/api/cron/jobs-cleanup", "Bearer s3cret"));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true });
    const pool = (await import("@/lib/db")).default;
    await pool.end();
  });
});
