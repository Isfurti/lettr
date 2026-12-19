import { describe, it, expect, afterAll, vi, beforeEach } from "vitest";
import pool from "@/lib/db";
import { BOARDS } from "@/lib/jobs/boards";
import { boardsForSlice, INGEST_SLICES, runSlice, sliceOf } from "@/lib/jobs/run-slice";
import { sourceKey } from "@/lib/jobs/sources";
import { cleanupJobs, expireOldJobs, latestRunPerSource, jobsStorage, lastRunTimes } from "@/lib/jobs-db";
import { ingestFeed } from "@/lib/jobs/ingest";
import type { Board, IngestSummary } from "@/lib/jobs/types";

const created: string[] = [];
const day = 86_400_000;
afterAll(async () => {
  if (created.length) {
    await pool.query("DELETE FROM jobs WHERE source = ANY($1)", [created]);
    await pool.query("DELETE FROM job_source_runs WHERE source = ANY($1)", [created]);
  }
  await pool.end();
});

describe("slices", () => {
  it("put every board in exactly one slice, and the same one each time", () => {
    const seen = new Map<string, number>();
    for (let s = 0; s < INGEST_SLICES; s++) for (const b of boardsForSlice(BOARDS, s)) seen.set(sourceKey(b), (seen.get(sourceKey(b)) ?? 0) + 1);
    expect(seen.size).toBe(BOARDS.length);
    expect([...seen.values()].every((n) => n === 1)).toBe(true);
    expect(sliceOf("greenhouse:acme")).toBe(sliceOf("greenhouse:acme"));
    expect(sliceOf("greenhouse:acme")).toBeGreaterThanOrEqual(0);
    expect(sliceOf("greenhouse:acme")).toBeLessThan(INGEST_SLICES);
  });
  it("a board keeps its slice when other boards are added", () => {
    const extra: Board[] = [...BOARDS, { provider: "greenhouse", board: "newco" }];
    const before = boardsForSlice(BOARDS, 2).map(sourceKey);
    const after = boardsForSlice(extra, 2).map(sourceKey);
    for (const k of before) expect(after).toContain(k);
  });
  it("every schedule in vercel.json names a slice that exists, once", async () => {
    const cfg = (await import("../vercel.json")).default as { crons: { path: string; schedule: string }[] };
    const ingest = cfg.crons.filter((c) => c.path.startsWith("/api/cron/jobs-ingest"));
    expect(ingest.map((c) => Number(c.path.split("/").pop())).sort()).toEqual([0, 1, 2, 3, 4, 5]);
    expect(ingest.every((c) => !c.path.includes("?"))).toBe(true); // no query string in a cron path
    expect(new Set(ingest.map((c) => c.schedule)).size).toBe(ingest.length); // spread over different hours
    expect(cfg.crons.length).toBeLessThanOrEqual(100);
  });
});

describe("runSlice", () => {
  const board = (n: string): Board => ({ provider: "remoteok", board: `t${n}-${Date.now()}` });
  const noGet = (async () => []) as never;
  const fake = (log: string[]) =>
    (async (o: Parameters<typeof ingestFeed>[0]): Promise<IngestSummary> => {
      log.push(o.source);
      return { source: o.source, runId: 0, fetched: 1, inserted: 1, updated: 0, removed: 0, error: null };
    }) as typeof ingestFeed;

  it("runs the boards that ran longest ago first, and records nothing for a switched-off provider", async () => {
    const [a, b, c] = [board("a"), board("b"), board("c")];
    created.push(sourceKey(a), sourceKey(b), sourceKey(c));
    await pool.query("INSERT INTO job_source_runs (source, started_at) VALUES ($1, now() - interval '3 days'), ($2, now() - interval '1 day')", [sourceKey(a), sourceKey(b)]);
    const log: string[] = [];
    const res = await runSlice({ boards: [b, a, c, { provider: "usajobs", board: "feed" }], get: noGet, budgetMs: 10_000, concurrency: 1, ingest: fake(log) });
    expect(log).toEqual([sourceKey(c), sourceKey(a), sourceKey(b)]); // never run, then oldest, then newest; usajobs is off without a key
    expect(res.skipped).toEqual([]);
  });

  it("stops starting boards when the time budget is used, and says which were skipped", async () => {
    const boards = [board("x"), board("y"), board("z")];
    boards.forEach((b) => created.push(sourceKey(b)));
    let t = 0;
    const log: string[] = [];
    const res = await runSlice({
      boards,
      get: noGet,
      budgetMs: 100,
      concurrency: 1,
      clock: () => t,
      ingest: (async (o) => {
        log.push(o.source);
        t += 60; // each board takes 60 ms of the 100 ms budget
        return { source: o.source, runId: 0, fetched: 0, inserted: 0, updated: 0, removed: 0, error: null };
      }) as typeof ingestFeed,
    });
    expect(log).toHaveLength(2);
    expect(res.skipped).toHaveLength(1);
  });
});

describe("source health and clean-up", () => {
  beforeEach(() => vi.useRealTimers());

  it("latestRunPerSource shows the newest run, problems first, with jobs showing", async () => {
    const ok = `greenhouse:ok${Date.now()}`;
    const bad = `lever:bad${Date.now()}`;
    created.push(ok, bad);
    await ingestFeed({ source: ok, policy: "full", fetchJobs: async () => [{ sourceJobId: "1", companyName: "A", title: "Analyst", applyUrl: "https://a.com/1" }] });
    await ingestFeed({ source: bad, policy: "full", fetchJobs: async () => { throw new Error("HTTP 404"); } });
    const rows = (await latestRunPerSource()).filter((r) => [ok, bad].includes(r.source));
    expect(rows.map((r) => r.source)).toEqual([bad, ok]); // the failing one first
    expect(rows[0].error).toMatch(/404/);
    expect(rows[1]).toMatchObject({ fetched: 1, inserted: 1, active: 1, error: null });
    expect((await lastRunTimes([ok, bad, "none:none"])).size).toBe(2);
  });

  it("reports the space the jobs table uses", async () => {
    const s = await jobsStorage();
    expect(s.jobsBytes).toBeGreaterThan(0);
    expect(s.databaseBytes).toBeGreaterThan(s.jobsBytes);
  });

  it("blanks descriptions 7 days after expiry and deletes rows 90 days after", async () => {
    const source = `greenhouse:clean${Date.now()}`;
    created.push(source);
    const t0 = new Date("2026-01-01T00:00:00Z");
    const job = (n: number) => ({ sourceJobId: `j${n}`, companyName: "A", title: `Role ${n}`, description: "Use SQL.", applyUrl: `https://a.com/${n}` });
    await ingestFeed({ source, policy: "full", fetchJobs: async () => [job(1), job(2)], now: t0 });
    // Job 2 expires at day 30; job 1 stays listed.
    await ingestFeed({ source, policy: "full", fetchJobs: async () => [job(1)], now: new Date(t0.getTime() + 29 * day) });
    await expireOldJobs(new Date(t0.getTime() + 31 * day)); // nothing yet: job 1 was seen at day 29
    const at = (d: number) => new Date(t0.getTime() + d * day);
    await pool.query("UPDATE jobs SET status = 'expired', expires_at = $2 WHERE source = $1 AND source_job_id = 'j2'", [source, at(30)]);

    let r = await cleanupJobs(at(36)); // 6 days after expiry: untouched
    expect(r.blanked).toBe(0);
    r = await cleanupJobs(at(38)); // 8 days after expiry: description goes, row stays
    const rows = (await pool.query("SELECT source_job_id, description_text FROM jobs WHERE source = $1 ORDER BY source_job_id", [source])).rows;
    expect(rows).toEqual([{ source_job_id: "j1", description_text: "Use SQL." }, { source_job_id: "j2", description_text: null }]);
    r = await cleanupJobs(at(121)); // 91 days after expiry: the row goes
    expect(r.deleted).toBeGreaterThanOrEqual(1);
    const left = (await pool.query("SELECT source_job_id FROM jobs WHERE source = $1", [source])).rows.map((x) => x.source_job_id);
    expect(left).toEqual(["j1"]);
  });

  it("drops run rows older than 30 days", async () => {
    const source = `greenhouse:runs${Date.now()}`;
    created.push(source);
    await pool.query("INSERT INTO job_source_runs (source, started_at) VALUES ($1, now() - interval '40 days'), ($1, now() - interval '2 days')", [source]);
    await cleanupJobs(new Date());
    const n = (await pool.query("SELECT count(*)::int AS n FROM job_source_runs WHERE source = $1", [source])).rows[0].n;
    expect(n).toBe(1);
  });
});
