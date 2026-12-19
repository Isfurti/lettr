import { BOARDS } from "@/lib/jobs/boards";
import { afterEach, describe, expect, it, vi } from "vitest";
import { INDIA_CANDIDATES } from "@/lib/jobs/candidates-india";
import { US_CANDIDATES } from "@/lib/jobs/candidates-us";
import { makeJsonGetter, type JsonGetter } from "@/lib/jobs/http";
import { PROBE_PROVIDERS, estimateBytes, probeCandidates, probeOne, slugVariants, statusOf, summarize, type CandidateResult } from "@/lib/jobs/probe";
import { PROVIDERS } from "@/lib/jobs/sources";

// The probe is read-only: if anything it imports reaches the database, importing it fails here.
vi.mock("@/lib/db", () => {
  throw new Error("the probe must not use the database");
});
vi.mock("@/lib/jobs-db", () => {
  throw new Error("the probe must not use the database");
});

const gh = (jobs: { id: number; title: string; place: string }[]) => ({
  jobs: jobs.map((j) => ({ id: j.id, title: j.title, company_name: "Acme", location: { name: j.place }, content: "x", absolute_url: `https://x/${j.id}` })),
});

/** A getter that answers per address: a feed, or a refusal worded the way lib/jobs/http.ts words it. */
function fake(answers: Record<string, unknown>): { get: JsonGetter; calls: string[] } {
  const calls: string[] = [];
  const get: JsonGetter = async (url) => {
    calls.push(url);
    const hit = Object.entries(answers).find(([k]) => url.includes(k));
    if (!hit) throw new Error(`HTTP 404 (${new URL(url).host})`);
    if (hit[1] instanceof Error) throw hit[1];
    return hit[1];
  };
  return { get, calls };
}

describe("slugVariants", () => {
  it("tries the guess, then the plain and hyphenated company name, once each", () => {
    expect(slugVariants({ company: "Urban Company", slug: "urbancompany" })).toEqual(["urbancompany", "urban-company"]);
    expect(slugVariants({ company: "Fi Money", slug: "fi" })).toEqual(["fi", "fimoney", "fi-money"]);
    expect(slugVariants({ company: "Cashfree Payments", slug: "Cashfree" })).toEqual(["cashfree", "cashfreepayments", "cashfree-payments"]);
  });
});

describe("statusOf", () => {
  it("reads the status from a refusal and ignores other errors", () => {
    expect(statusOf("HTTP 404 (boards-api.greenhouse.io)")).toBe(404);
    expect(statusOf("HTTP 503 (api.lever.co)")).toBe(503);
    expect(statusOf("answered with HTML, not JSON (api.lever.co)")).toBeNull();
  });
});

describe("the real getter words a refusal the way statusOf expects", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("a 404 comes out as HTTP 404", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 404 })));
    const err = await makeJsonGetter({ retries: 0 })("https://boards-api.greenhouse.io/v1/boards/x/jobs").catch((e: Error) => e);
    expect(statusOf((err as Error).message)).toBe(404);
  });
});

describe("probeOne", () => {
  it("counts jobs and India jobs, shows India samples first, and reads the feed's company name", async () => {
    const { get } = fake({
      "boards/acme/jobs": gh([
        { id: 1, title: "Engineer", place: "San Francisco, CA" },
        { id: 2, title: "Designer", place: "Bengaluru, India" },
        { id: 3, title: "Analyst", place: "Pune" },
      ]),
    });
    const a = await probeOne("greenhouse", "acme", get);
    expect(a).toMatchObject({ outcome: "found", jobs: 3, india: 2, feedCompany: "Acme", status: null });
    expect(a.samples.map((s) => s.title)).toEqual(["Designer", "Analyst"]);
  });

  it("tells an empty board from a missing one and from another failure", async () => {
    const { get } = fake({ "boards/empty/jobs": { jobs: [] }, "boards/broken/jobs": new Error("answered with HTML, not JSON (x)") });
    expect(await probeOne("greenhouse", "empty", get)).toMatchObject({ outcome: "empty", jobs: 0 });
    expect(await probeOne("greenhouse", "missing", get)).toMatchObject({ outcome: "not_found", status: 404 });
    expect(await probeOne("greenhouse", "broken", get)).toMatchObject({ outcome: "error", status: null });
  });
});

describe("probeCandidates", () => {
  it("shows every provider that has the first name that works, and tries no further names", async () => {
    const { get, calls } = fake({
      "boards/acme/jobs": gh([{ id: 1, title: "A", place: "Pune" }]),
      "v0/postings/acme": [{ id: "l1", text: "B", categories: { location: "Mumbai" }, hostedUrl: "https://x/l1" }],
    });
    const { results } = await probeCandidates([{ company: "Acme Labs", slug: "acme" }], { get, budgetMs: 60_000 });
    const found = results[0].attempts.filter((a) => a.outcome === "found").map((a) => a.provider).sort();
    expect(found).toEqual(["greenhouse", "lever"]);
    expect(results[0].attempts).toHaveLength(3); // one name at three providers
    expect(calls.some((u) => u.includes("acmelabs") || u.includes("acme-labs"))).toBe(false);
  });

  it("moves to the next name when nothing is found, and ends with no hit when no name works", async () => {
    const { get } = fake({});
    const { results } = await probeCandidates([{ company: "Fi Money", slug: "fi" }], { get, budgetMs: 60_000 });
    expect(results[0].checked).toBe(true);
    expect(results[0].attempts).toHaveLength(9); // three names at three providers
    expect(results[0].attempts.every((a) => a.outcome === "not_found")).toBe(true);
  });

  it("finds a company under its plain name when the guess is wrong", async () => {
    const { get } = fake({ "boards/fimoney/jobs": gh([{ id: 1, title: "A", place: "Bengaluru" }]) });
    const { results } = await probeCandidates([{ company: "Fi Money", slug: "fi" }], { get, budgetMs: 60_000 });
    expect(results[0].attempts.find((a) => a.outcome === "found")?.slug).toBe("fimoney");
  });

  it("stops starting companies when the time budget is used, and says which were not tried", async () => {
    let now = 0;
    const get: JsonGetter = async () => {
      now += 10_000;
      throw new Error("HTTP 404 (x)");
    };
    const list = Array.from({ length: 6 }, (_, i) => ({ company: `Co ${i}`, slug: `co${i}` }));
    const { results } = await probeCandidates(list, { get, budgetMs: 25_000, concurrency: 1, clock: () => now });
    expect(results.map((r) => r.checked)).toEqual([true, false, false, false, false, false]);
    expect(results[1].attempts).toEqual([]);
  });
});

describe("estimateBytes", () => {
  it("uses the larger of the stored average and 8 KB a job", () => {
    expect(estimateBytes(100, { jobsRows: 1000, jobsBytes: 40_000_000 })).toEqual({ bytes: 4_000_000, perJob: 40_000 });
    expect(estimateBytes(100, { jobsRows: 1000, jobsBytes: 1_000_000 })).toEqual({ bytes: 819_200, perJob: 8192 });
    expect(estimateBytes(100, { jobsRows: 3, jobsBytes: 9_999_999 })).toEqual({ bytes: 819_200, perJob: 8192 });
  });
});

describe("Lever's second host", () => {
  it("finds a board that only the EU host has", async () => {
    const { get } = fake({ "api.eu.lever.co/v0/postings/eucorp": [{ id: "e1", text: "T", categories: { location: "Pune" }, hostedUrl: "https://x/e1" }] });
    expect(await probeOne("lever", "eucorp", get)).toMatchObject({ outcome: "found", jobs: 1, india: 1 });
  });
});

describe("what the page files where", () => {
  const found = (provider: "greenhouse" | "lever", jobs: number, india: number) => ({
    provider, slug: "x", outcome: "found" as const, status: null, jobs, india, us: 0, feedCompany: "X", samples: [], error: null,
  });
  const miss = (outcome: "not_found" | "error" | "empty") => ({
    provider: "greenhouse" as const, slug: "x", outcome, status: outcome === "not_found" ? 404 : null, jobs: 0, india: 0, us: 0, feedCompany: null, samples: [],
    error: outcome === "error" ? "timeout" : null,
  });
  const r = (company: string, attempts: CandidateResult["attempts"], extra: Partial<CandidateResult> = {}): CandidateResult => ({ company, attempts, checked: true, ...extra });

  it("never files an error or a cut-off under 'found nothing', and keeps empty boards apart", () => {
    const out = summarize([
      r("Works", [found("greenhouse", 10, 4)]),
      r("Two", [found("greenhouse", 5, 1), found("lever", 20, 9)]),
      r("Nothing", [miss("not_found"), miss("not_found")]),
      r("Slow", [miss("not_found"), miss("error")]),
      r("Cut", [miss("not_found")], { cutOff: true }),
      r("Quiet", [miss("empty"), miss("not_found")]),
      { company: "Late", attempts: [], checked: false },
    ]);
    expect(out.withHits.map((x) => x.company)).toEqual(["Works", "Two"]);
    expect(out.nothing.map((x) => x.company)).toEqual(["Nothing"]);
    expect(out.couldNot.map((x) => x.company)).toEqual(["Slow", "Cut"]);
    expect(out.emptyOnly.map((x) => x.company)).toEqual(["Quiet"]);
    expect(out.notChecked.map((x) => x.company)).toEqual(["Late"]);
  });

  it("counts a company once, from the provider with more jobs", () => {
    const out = summarize([r("Works", [found("greenhouse", 10, 4)]), r("Two", [found("greenhouse", 5, 1), found("lever", 20, 9)])]);
    expect(out.totalJobs).toBe(30);
    expect(out.indiaJobs).toBe(13);
  });

  it("probeCandidates marks a company cut off when time runs out between names", async () => {
    let now = 0;
    const get: JsonGetter = async () => {
      now += 10_000;
      throw new Error("HTTP 404 (x)");
    };
    const { results } = await probeCandidates([{ company: "Fi Money", slug: "fi" }], { get, budgetMs: 25_000, concurrency: 1, clock: () => now });
    expect(results[0]).toMatchObject({ checked: true, cutOff: true });
    expect(results[0].attempts.length).toBeLessThan(9);
  });

  it("probeCandidates keeps going past an error at one provider and files the company as could-not-check", async () => {
    const { get } = fake({ "boards/slow/jobs": new Error("run time limit reached (boards-api.greenhouse.io)") });
    const { results } = await probeCandidates([{ company: "Slow", slug: "slow" }], { get, budgetMs: 60_000 });
    expect(results[0].attempts.some((a) => a.outcome === "error")).toBe(true);
    expect(summarize(results).couldNot.map((x) => x.company)).toEqual(["Slow"]);
  });
});

describe("a candidate with a named provider", () => {
  it("tries only that provider and that exact board name", async () => {
    const { get, calls } = fake({ "boards/exactname/jobs": gh([{ id: 1, title: "A", place: "Pune" }]) });
    const { results } = await probeCandidates([{ company: "Some Co", slug: "ExactName", provider: "greenhouse" }], { get, budgetMs: 60_000 });
    expect(results[0].attempts).toHaveLength(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("ExactName");
    expect(results[0].attempts[0]).toMatchObject({ provider: "greenhouse", slug: "ExactName", outcome: "not_found" });
  });
  it("finds jobs on the named provider and keeps the case of the name", async () => {
    const { get, calls } = fake({ "boards/ExactName/jobs": gh([{ id: 1, title: "A", place: "Pune, India" }]) });
    const { results } = await probeCandidates([{ company: "Some Co", slug: "ExactName", provider: "greenhouse" }], { get, budgetMs: 60_000 });
    expect(calls).toHaveLength(1);
    expect(results[0].attempts[0]).toMatchObject({ provider: "greenhouse", slug: "ExactName", outcome: "found", jobs: 1, india: 1 });
  });
  it("slugVariants gives one name when a provider is named", () => {
    expect(slugVariants({ company: "Some Co", slug: "x", provider: "workable" })).toEqual(["x"]);
  });
});

describe("the candidate list", () => {
  it("does not repeat a company that is already in BOARDS", () => {
    const have = new Set(BOARDS.map((b) => `${b.provider}:${b.board.toLowerCase()}`));
    const slugs = new Set(BOARDS.map((b) => b.board.toLowerCase()));
    for (const c of INDIA_CANDIDATES) {
      if (c.provider) expect(have.has(`${c.provider}:${c.slug.toLowerCase()}`)).toBe(false);
      else expect(slugs.has(c.slug.toLowerCase())).toBe(false);
    }
  });
  it("has no search label in a company name", () => {
    for (const c of INDIA_CANDIDATES) expect(c.company).not.toMatch(/found by search/i);
  });
  it("has unique company names, plain board names, and only providers the check can read", () => {
    const names = INDIA_CANDIDATES.map((c) => c.company);
    expect(new Set(names).size).toBe(names.length);
    for (const c of INDIA_CANDIDATES) expect(c.slug).toMatch(/^[A-Za-z0-9][A-Za-z0-9-]*$/);
    for (const p of PROBE_PROVIDERS) expect(PROVIDERS[p]?.id).toBe(p);
    for (const c of INDIA_CANDIDATES) if (c.provider) expect(PROVIDERS[c.provider]?.id).toBe(c.provider);
    // Names the check showed belong to other companies must not come back.
    for (const gone of ["Slice", "Fi Money", "Scaler", "Coursera"]) expect(names).not.toContain(gone);
  });
});

describe("the US check", () => {
  it("counts US jobs apart from India jobs, and shows the asked-for region's jobs first", async () => {
    const feed = gh([
      { id: 1, title: "Analyst", place: "Bengaluru, India" },
      { id: 2, title: "Engineer", place: "Austin, TX" },
      { id: 3, title: "Designer", place: "New York, NY, United States" },
    ]);
    const { get } = fake({ "boards-api.greenhouse.io/v1/boards/acme": feed });
    const us = await probeOne("greenhouse", "acme", get, "US");
    expect(us).toMatchObject({ outcome: "found", jobs: 3, us: 2, india: 1 });
    expect(us.samples.map((x) => x.title)).toEqual(["Engineer", "Designer"]);
    const india = await probeOne("greenhouse", "acme", get);
    expect(india.samples[0].title).toBe("Analyst");
  });
  it("passes the region down to every board it tries", async () => {
    const feed = gh([
      { id: 1, title: "Analyst", place: "Pune, India" },
      { id: 2, title: "Engineer", place: "Austin, TX" },
    ]);
    const { get } = fake({ "boards-api.greenhouse.io/v1/boards/acme": feed });
    const run = (region: "IN" | "US") => probeCandidates([{ company: "Acme", slug: "acme" }], { get, budgetMs: 10_000, region });
    const us = await run("US");
    const inn = await run("IN");
    expect(us.results[0].attempts.find((a) => a.outcome === "found")!.samples[0].title).toBe("Engineer");
    expect(inn.results[0].attempts.find((a) => a.outcome === "found")!.samples[0].title).toBe("Analyst");
  });
  it("adds up US jobs once per company in the summary", () => {
    const hit = (provider: "greenhouse" | "lever", jobs: number, us: number) => ({
      provider, slug: "x", outcome: "found" as const, status: null, jobs, india: 0, us, feedCompany: "X", samples: [], error: null,
    });
    const out = summarize([
      { company: "A", checked: true, attempts: [hit("greenhouse", 10, 7)] },
      { company: "B", checked: true, attempts: [hit("greenhouse", 5, 1), hit("lever", 20, 12)] },
    ]);
    expect(out.usJobs).toBe(19);
  });
  it("lists plain, unique names that are not already in BOARDS", () => {
    const slugs = new Set(BOARDS.map((b) => b.board.toLowerCase()));
    const names = US_CANDIDATES.map((c) => c.company);
    expect(new Set(names).size).toBe(names.length);
    expect(US_CANDIDATES.length).toBeGreaterThan(30);
    for (const c of US_CANDIDATES) {
      expect(c.slug).toMatch(/^[A-Za-z0-9][A-Za-z0-9-]*$/);
      expect(slugs.has(c.slug.toLowerCase())).toBe(false);
      if (c.provider) expect(PROVIDERS[c.provider]?.id).toBe(c.provider);
    }
  });
});
