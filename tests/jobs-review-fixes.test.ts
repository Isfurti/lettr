import { describe, it, expect, afterAll, afterEach, vi } from "vitest";
import { randomUUID } from "node:crypto";
import pool from "@/lib/db";
import { cleanText, htmlToText, normalizeJob, scamReason } from "@/lib/jobs/normalize";
import { inferCountry } from "@/lib/jobs/places";
import { ingestFeed } from "@/lib/jobs/ingest";
import { upsertJobs } from "@/lib/jobs-db";
import { smartrecruiters, DETAIL_CAP } from "@/lib/jobs/readers/smartrecruiters";
import { markIncomplete } from "@/lib/jobs/types";
import { makeJsonGetter } from "@/lib/jobs/http";
import type { NormalizedJob, RawJob } from "@/lib/jobs/types";

const sources: string[] = [];
const newSource = () => {
  const s = `test:${randomUUID().slice(0, 8)}`;
  sources.push(s);
  return s;
};
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await pool.query("DELETE FROM jobs WHERE source = ANY($1)", [sources]);
  await pool.query("DELETE FROM job_source_runs WHERE source = ANY($1)", [sources]);
  await pool.end();
});

const raw = (n: number, over: Partial<RawJob> = {}): RawJob => ({
  sourceJobId: `j${n}`, companyName: "Acme", title: `Analyst ${n}`, locationText: "Pune, India",
  applyUrl: `https://example.com/${n}`, description: "Use SQL.", ...over,
});
const t0 = new Date("2026-03-01T10:00:00Z");

describe("text Postgres can store", () => {
  it("cuts by whole characters and drops NUL and lone halves", () => {
    const title = "a".repeat(199) + "😀😀";
    const j = normalizeJob(raw(1, { title }), "full")!;
    expect(Array.from(j.title)).toHaveLength(200);
    expect(j.title.isWellFormed()).toBe(true);
    expect(cleanText("a\u0000b\ud83dc")).toBe("abc");
    expect(normalizeJob(raw(2, { title: "Dev\u0000 Ops", description: "x\u0000y" }), "full")).toMatchObject({ title: "Dev Ops", descriptionText: "xy" });
  });

  it("one bad row does not stop the rest of its batch", async () => {
    const source = newSource();
    const good = normalizeJob(raw(1), "full") as NormalizedJob;
    const bad = { ...good, sourceJobId: "bad", title: "Has\u0000NUL" };
    const other = normalizeJob(raw(3), "full") as NormalizedJob;
    const r = await upsertJobs(source, [good, bad, other], t0);
    expect(r).toEqual({ inserted: 2, updated: 0, skipped: 1 });
  });
});

describe("HTML to text", () => {
  it("keeps a less-than sign in ordinary text", () => {
    expect(htmlToText("<p>Pay: salary < 100k and > 50k</p>")).toBe("Pay: salary < 100k and > 50k");
  });
  it("reads an escaped-HTML feed and decodes the rest once", () => {
    expect(htmlToText("&lt;p&gt;Fish &amp;amp; chips&lt;/p&gt;&lt;ul&gt;&lt;li&gt;SQL&lt;/li&gt;&lt;/ul&gt;")).toBe("Fish & chips\n\n- SQL");
    // The author's own "<b>" is text, not a tag: the tags were taken out before it was decoded.
    expect(htmlToText("&lt;p&gt;a &amp;lt;b&amp;gt; c&lt;/p&gt;")).toBe("a <b> c");
  });
  it("drops script, style and comments", () => {
    expect(htmlToText("<p>Hi</p><script>alert(1)</script><style>p{}</style><!-- note -->")).toBe("Hi");
  });
});

describe("scam patterns", () => {
  it("does not flag a warning that no fee is ever asked", () => {
    expect(scamReason("Analyst", "We will never ask candidates to pay a processing fee.")).toBeNull();
    expect(scamReason("Bank teller", "Handle check cashing and deposits at the counter.")).toBeNull();
  });
  it("still flags a real fee request", () => {
    expect(scamReason("Data entry", "A refundable registration fee is required before you start.")).not.toBeNull();
    expect(scamReason("Assistant", "Become a mystery shopper today")).not.toBeNull();
  });
});

describe("country guesses", () => {
  it("reads a state code before a UK city name, and does not mistake New Mexico or New South Wales", () => {
    expect(inferCountry("Cambridge, MA")).toBe("US");
    expect(inferCountry("Cambridge, UK")).toBe("GB");
    expect(inferCountry("Albuquerque, New Mexico")).not.toBe("MX");
    expect(inferCountry("Sydney, New South Wales")).not.toBe("GB");
    expect(inferCountry("Mexico City, Mexico")).toBe("MX");
  });
});

describe("a feed that was cut short", () => {
  it("removes nothing when the reader hit its page limit", async () => {
    const source = newSource();
    await ingestFeed({ source, policy: "full", fetchJobs: async () => [raw(1), raw(2)], now: t0 });
    const later = new Date(t0.getTime() + 86_400_000);
    const s = await ingestFeed({ source, policy: "full", fetchJobs: async () => markIncomplete([raw(1)], true), now: later });
    expect(s.removed).toBe(0);
    expect(s.error).toContain("page limit");
    const same = await ingestFeed({ source, policy: "full", fetchJobs: async () => [raw(1)], now: new Date(later.getTime() + 86_400_000) });
    expect(same.removed).toBe(1); // a complete list still removes
  });
});

describe("overlapping runs", () => {
  it("never moves a sighting time backwards, so a slow run cannot hide a live job", async () => {
    const source = newSource();
    const late = new Date(t0.getTime() + 3600_000);
    await ingestFeed({ source, policy: "full", fetchJobs: async () => [raw(1)], now: late });
    await ingestFeed({ source, policy: "full", fetchJobs: async () => [raw(1)], now: t0 }); // an older run finishing last
    const r = await pool.query("SELECT last_seen_at, expires_at FROM jobs WHERE source = $1", [source]);
    expect(new Date(r.rows[0].last_seen_at).getTime()).toBe(late.getTime());
    expect(new Date(r.rows[0].expires_at).getTime()).toBe(late.getTime() + 30 * 86_400_000);
  });
});

describe("SmartRecruiters details", () => {
  const content = Array.from({ length: 60 }, (_, i) => ({ id: String(i), name: `Job ${i}`, location: {} }));
  const run = async (day: number) => {
    vi.spyOn(Date, "now").mockReturnValue(day * 86_400_000);
    const calls: string[] = [];
    const get = (async (url: string) => {
      calls.push(url);
      if (url.includes("limit=100")) return { totalFound: 60, content };
      return {};
    }) as never;
    await smartrecruiters({ provider: "smartrecruiters", board: "big" }, get);
    return new Set(calls.filter((u) => /postings\/\d+$/.test(u)).map((u) => u.split("/").pop()));
  };
  it("gives every job a turn over a few days", async () => {
    const seen = new Set<string>();
    for (const day of [100, 101, 102]) {
      const ids = await run(day);
      expect(ids.size).toBe(DETAIL_CAP);
      ids.forEach((i) => seen.add(i as string));
    }
    expect(seen.size).toBe(60);
  });
  it("marks a list longer than its page limit as cut", async () => {
    const get = (async () => ({ totalFound: 900, content: content.slice(0, 50) })) as never;
    const jobs = await smartrecruiters({ provider: "smartrecruiters", board: "big" }, get);
    expect((jobs as { incomplete?: boolean }).incomplete).toBe(true);
  });
});

describe("run deadline", () => {
  it("refuses to start a request past the deadline", async () => {
    const get = makeJsonGetter({ deadline: Date.now() - 1 });
    await expect(get("https://example.com/x.json")).rejects.toThrow(/run time limit reached/);
  });
});
