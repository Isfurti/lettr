import { describe, it, expect, beforeEach, afterEach } from "vitest";

const req = (path: string, auth?: string) => new Request(`https://x.test${path}`, { headers: auth ? { authorization: auth } : {} });
const slice = (s: string) => ({ params: Promise.resolve({ slice: s }) });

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
    const ingest = await import("@/app/api/cron/jobs-ingest/[slice]/route");
    const cleanup = await import("@/app/api/cron/jobs-cleanup/route");
    expect((await ingest.GET(req("/api/cron/jobs-ingest/0"), slice("0"))).status).toBe(401);
    expect((await ingest.GET(req("/api/cron/jobs-ingest/0", "Bearer nope"), slice("0"))).status).toBe(401);
    expect((await cleanup.GET(req("/api/cron/jobs-cleanup"))).status).toBe(401);
  });

  it("answer 401 even when no secret is configured", async () => {
    delete process.env.CRON_SECRET;
    const ingest = await import("@/app/api/cron/jobs-ingest/[slice]/route");
    expect((await ingest.GET(req("/api/cron/jobs-ingest/0", "Bearer undefined"), slice("0"))).status).toBe(401);
  });

  it("ingest rejects a missing, bad or out-of-range slice and an unknown board", async () => {
    const ingest = await import("@/app/api/cron/jobs-ingest/[slice]/route");
    for (const q of ["-1", "6", "x", "1.5", "007x", ""]) {
      expect((await ingest.GET(req(`/api/cron/jobs-ingest/${q}`, "Bearer s3cret"), slice(q))).status).toBe(400);
    }
    expect((await ingest.GET(req("/api/cron/jobs-ingest/board?source=greenhouse:not-in-the-list", "Bearer s3cret"), slice("board"))).status).toBe(404);
    expect((await ingest.GET(req("/api/cron/jobs-ingest/board", "Bearer s3cret"), slice("board"))).status).toBe(404);
  });

  it("each sets its own maximum run time", async () => {
    const ingest = await import("@/app/api/cron/jobs-ingest/[slice]/route");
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
