import { afterEach, describe, expect, it, vi } from "vitest";
import { INDIA_CANDIDATES } from "@/lib/jobs/candidates-india";
import { makeJsonGetter, type JsonGetter } from "@/lib/jobs/http";
import { estimateBytes, probeCandidates, probeOne, slugVariants, statusOf } from "@/lib/jobs/probe";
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
  it("uses the average stored job when there are enough rows, else the 8 KB guess", () => {
    expect(estimateBytes(100, { jobsRows: 1000, jobsBytes: 4_000_000 })).toEqual({ bytes: 400_000, measured: true });
    expect(estimateBytes(100, { jobsRows: 3, jobsBytes: 9_999_999 })).toEqual({ bytes: 819_200, measured: false });
  });
});

describe("the candidate list", () => {
  it("has unique company names, plain board names, and only providers the check can read", () => {
    const names = INDIA_CANDIDATES.map((c) => c.company);
    expect(new Set(names).size).toBe(names.length);
    for (const c of INDIA_CANDIDATES) expect(c.slug).toMatch(/^[a-z0-9][a-z0-9-]*$/);
    for (const p of ["greenhouse", "lever", "ashby"]) expect(PROVIDERS[p]).toBeTruthy();
  });
});
