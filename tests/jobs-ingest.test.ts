import { describe, it, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import pool from "@/lib/db";
import { ingestFeed } from "@/lib/jobs/ingest";
import { expireOldJobs } from "@/lib/jobs-db";
import type { RawJob } from "@/lib/jobs/types";

const created: string[] = [];
function newSource(): string {
  const s = `test:${randomUUID().slice(0, 8)}`;
  created.push(s);
  return s;
}
afterAll(async () => {
  if (created.length) {
    await pool.query("DELETE FROM jobs WHERE source = ANY($1)", [created]);
    await pool.query("DELETE FROM job_source_runs WHERE source = ANY($1)", [created]);
  }
  await pool.end();
});

function job(n: number, over: Partial<RawJob> = {}): RawJob {
  return {
    sourceJobId: `j${n}`,
    companyName: "Acme",
    title: `Data Analyst ${n}`,
    locationText: "Pune, India",
    applyUrl: `https://example.com/jobs/${n}`,
    description: "<p>Use SQL and Excel to build dashboards.</p>",
    ...over,
  };
}
const feed = (jobs: RawJob[]) => async () => jobs;
const rows = async (source: string) => (await pool.query("SELECT * FROM jobs WHERE source = $1 ORDER BY source_job_id", [source])).rows;
const t0 = new Date("2026-03-01T10:00:00Z");
const days = (d: number) => new Date(t0.getTime() + d * 86_400_000);

describe("ingestFeed", () => {
  it("running twice gives the same rows and keeps the slugs", async () => {
    const source = newSource();
    const jobs = [job(1), job(2), job(3)];
    const a = await ingestFeed({ source, policy: "full", fetchJobs: feed(jobs), now: t0 });
    expect([a.fetched, a.inserted, a.updated, a.removed, a.error]).toEqual([3, 3, 0, 0, null]);
    const first = await rows(source);
    const b = await ingestFeed({ source, policy: "full", fetchJobs: feed(jobs), now: days(1) });
    expect([b.fetched, b.inserted, b.updated, b.removed]).toEqual([3, 0, 3, 0]);
    const second = await rows(source);
    expect(second).toHaveLength(3);
    expect(second.map((r) => r.slug)).toEqual(first.map((r) => r.slug));
    expect(second.map((r) => r.id)).toEqual(first.map((r) => r.id));
    expect(second.every((r) => r.status === "active")).toBe(true);
  });

  it("keeps the slug when the title changes, and updates the other details", async () => {
    const source = newSource();
    await ingestFeed({ source, policy: "full", fetchJobs: feed([job(1)]), now: t0 });
    const before = (await rows(source))[0];
    await ingestFeed({ source, policy: "full", fetchJobs: feed([job(1, { title: "Lead Data Analyst" })]), now: days(1) });
    const after = (await rows(source))[0];
    expect(after.title).toBe("Lead Data Analyst");
    expect(after.slug).toBe(before.slug);
    expect(new Date(after.first_seen_at).toISOString()).toBe(t0.toISOString());
    expect(new Date(after.last_seen_at).toISOString()).toBe(days(1).toISOString());
  });

  it("a failed fetch removes nothing and records the error", async () => {
    const source = newSource();
    await ingestFeed({ source, policy: "full", fetchJobs: feed([job(1), job(2)]), now: t0 });
    const r = await ingestFeed({
      source,
      policy: "full",
      fetchJobs: async () => {
        throw new Error("HTTP 503");
      },
      now: days(1),
    });
    expect(r.error).toMatch(/fetch failed: HTTP 503/);
    expect((await rows(source)).filter((x) => x.status === "active")).toHaveLength(2);
    const run = (await pool.query("SELECT error, finished_at FROM job_source_runs WHERE id = $1", [r.runId])).rows[0];
    expect(run.error).toMatch(/503/);
    expect(run.finished_at).not.toBeNull();
  });

  it("removes nothing when the job count drops by more than half, or comes back empty", async () => {
    const source = newSource();
    await ingestFeed({ source, policy: "full", fetchJobs: feed([job(1), job(2), job(3), job(4)]), now: t0 });
    const drop = await ingestFeed({ source, policy: "full", fetchJobs: feed([job(1)]), now: days(1) });
    expect(drop.removed).toBe(0);
    expect(drop.error).toMatch(/removal skipped/);
    expect((await rows(source)).filter((x) => x.status === "active")).toHaveLength(4);
    const empty = await ingestFeed({ source, policy: "full", fetchJobs: feed([]), now: days(2) });
    expect(empty.removed).toBe(0);
    expect((await rows(source)).filter((x) => x.status === "active")).toHaveLength(4);
  });

  it("removes jobs the source stopped listing, and revives one that is listed again", async () => {
    const source = newSource();
    await ingestFeed({ source, policy: "full", fetchJobs: feed([job(1), job(2), job(3), job(4)]), now: t0 });
    const r = await ingestFeed({ source, policy: "full", fetchJobs: feed([job(1), job(2), job(3)]), now: days(1) });
    expect(r.removed).toBe(1);
    expect((await rows(source)).find((x) => x.source_job_id === "j4")!.status).toBe("removed");
    await ingestFeed({ source, policy: "full", fetchJobs: feed([job(1), job(2), job(3), job(4)]), now: days(2) });
    expect((await rows(source)).find((x) => x.source_job_id === "j4")!.status).toBe("active");
  });

  it("leaves other sources alone", async () => {
    const a = newSource();
    const b = newSource();
    await ingestFeed({ source: a, policy: "full", fetchJobs: feed([job(1), job(2)]), now: t0 });
    await ingestFeed({ source: b, policy: "full", fetchJobs: feed([job(1), job(2)]), now: t0 });
    await ingestFeed({ source: a, policy: "full", fetchJobs: feed([job(1), job(2)]), now: days(1) });
    expect((await rows(b)).every((x) => x.status === "active")).toBe(true);
  });

  it("stores a scam-pattern job hidden, and an admin-hidden job stays hidden when listed again", async () => {
    const source = newSource();
    const scam = job(2, { description: "Pay a registration fee to start" });
    await ingestFeed({ source, policy: "full", fetchJobs: feed([job(1), scam]), now: t0 });
    expect((await rows(source)).map((r) => [r.status, r.hidden_reason])).toEqual([["active", null], ["hidden", "scam"]]);
    await pool.query("UPDATE jobs SET status = 'hidden', hidden_reason = 'admin' WHERE source = $1 AND source_job_id = 'j1'", [source]);
    await ingestFeed({ source, policy: "full", fetchJobs: feed([job(1), scam]), now: days(1) });
    expect((await rows(source)).map((r) => r.status)).toEqual(["hidden", "hidden"]);
  });

  it("a scam-hidden job comes back when its text no longer matches, an admin-hidden one does not", async () => {
    const source = newSource();
    await ingestFeed({ source, policy: "full", fetchJobs: feed([job(1), job(2, { description: "Pay a registration fee to start" })]), now: t0 });
    await pool.query("UPDATE jobs SET status = 'hidden', hidden_reason = 'admin' WHERE source = $1 AND source_job_id = 'j1'", [source]);
    await ingestFeed({ source, policy: "full", fetchJobs: feed([job(1, { title: "Data Analyst 1b" }), job(2)]), now: days(1) });
    const r = await rows(source);
    expect(r.map((x) => [x.status, x.hidden_reason])).toEqual([["hidden", "admin"], ["active", null]]);
  });

  it("only touches a job whose content did not change", async () => {
    const source = newSource();
    await ingestFeed({ source, policy: "full", fetchJobs: feed([job(1), job(2)]), now: t0 });
    const before = (await pool.query("SELECT source_job_id, xmin::text AS x, content_hash FROM jobs WHERE source = $1 ORDER BY 1", [source])).rows;
    const s = await ingestFeed({ source, policy: "full", fetchJobs: feed([job(1), job(2, { title: "Renamed role" })]), now: days(1) });
    expect([s.inserted, s.updated]).toEqual([0, 2]);
    const after = await rows(source);
    expect(after[0].last_seen_at.getTime()).toBe(days(1).getTime()); // touched
    expect(after[0].content_hash).toBe(before[0].content_hash); // not rewritten
    expect(after[1].title).toBe("Renamed role"); // changed one rewritten
    expect(after[1].content_hash).not.toBe(before[1].content_hash);
  });

  it("a run that read no description keeps the stored one and does not rewrite the job", async () => {
    const source = newSource();
    await ingestFeed({ source, policy: "full", fetchJobs: feed([job(1)]), now: t0 });
    const before = (await rows(source))[0];
    await ingestFeed({ source, policy: "full", fetchJobs: feed([job(1, { description: null })]), now: days(1) });
    const after = (await rows(source))[0];
    expect(after.description_text).toBe(before.description_text);
    expect(after.content_hash).toBe(before.content_hash);
    expect(after.last_seen_at.getTime()).toBe(days(1).getTime());
  });

  it("an excerpt-only source never stores a full description", async () => {
    const source = newSource();
    await ingestFeed({ source, policy: "excerpt", fetchJobs: feed([job(1, { description: "word ".repeat(3000) })]), now: t0 });
    const r = (await rows(source))[0];
    expect(r.display).toBe("excerpt");
    expect(r.description_text.length).toBeLessThan(700);
  });

  it("ignores entries that cannot be shown and a job listed twice in one feed", async () => {
    const source = newSource();
    const r = await ingestFeed({
      source,
      policy: "full",
      fetchJobs: feed([job(1), job(1, { title: "Duplicate listing" }), job(2, { applyUrl: "javascript:alert(1)" })]),
      now: t0,
    });
    expect(r.fetched).toBe(2); // the bad link is dropped before counting
    const saved = await rows(source);
    expect(saved).toHaveLength(1);
    expect(saved[0].title).toBe("Duplicate listing"); // the last one wins
  });

  it("gives the same job from two sources the same dedupe key", async () => {
    const a = newSource();
    const b = newSource();
    await ingestFeed({ source: a, policy: "full", fetchJobs: feed([job(1)]), now: t0 });
    await ingestFeed({ source: b, policy: "full", fetchJobs: feed([job(9, { companyName: "ACME Inc.", title: "data analyst 1" })]), now: t0 });
    expect((await rows(a))[0].dedupe_key).toBe((await rows(b))[0].dedupe_key);
  });

  it("records one source-run row per run", async () => {
    const source = newSource();
    await ingestFeed({ source, policy: "full", fetchJobs: feed([job(1)]), now: t0 });
    await ingestFeed({ source, policy: "full", fetchJobs: feed([job(1)]), now: days(1) });
    const runs = (await pool.query("SELECT inserted, updated FROM job_source_runs WHERE source = $1 ORDER BY id", [source])).rows;
    expect(runs).toEqual([
      { inserted: 1, updated: 0 },
      { inserted: 0, updated: 1 },
    ]);
  });
});

describe("expireOldJobs", () => {
  it("expires a job 30 days after the source last listed it, never one it still lists", async () => {
    const source = newSource();
    await ingestFeed({ source, policy: "full", fetchJobs: feed([job(1), job(2)]), now: t0 });
    // Day 20: the source lists job 1 only. One of two is exactly half, so removal runs and job 2 goes.
    await ingestFeed({ source, policy: "full", fetchJobs: feed([job(1)]), now: days(20) });
    const mid = await expireOldJobs(days(31));
    expect(mid).toBeGreaterThanOrEqual(0);
    const s = Object.fromEntries((await rows(source)).map((r) => [r.source_job_id, r.status]));
    expect(s.j1).toBe("active"); // listed on day 20, expires day 50
    expect(s.j2).toBe("removed"); // removed on day 20 by the source dropping it
    await expireOldJobs(days(51));
    const after = Object.fromEntries((await rows(source)).map((r) => [r.source_job_id, r.status]));
    expect(after.j1).toBe("expired");
    expect(after.j2).toBe("removed"); // removed stays removed
  });

  it("expires jobs of a source that stopped being fetched at all", async () => {
    const source = newSource();
    await ingestFeed({ source, policy: "full", fetchJobs: feed([job(1)]), now: t0 });
    await expireOldJobs(days(29));
    expect((await rows(source))[0].status).toBe("active");
    await expireOldJobs(days(31));
    expect((await rows(source))[0].status).toBe("expired");
  });
});
