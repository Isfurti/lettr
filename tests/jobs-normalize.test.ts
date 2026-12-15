import { describe, it, expect } from "vitest";
import { htmlToText, normalizeJob, dedupeKey, makeSlug, safeHttpUrl, scamReason, EXCERPT_CHARS } from "@/lib/jobs/normalize";
import { removalAllowed } from "@/lib/jobs/ingest";
import type { RawJob } from "@/lib/jobs/types";

const base: RawJob = {
  sourceJobId: "1",
  companyName: "Acme Inc",
  title: "Senior Data Analyst",
  locationText: "Pune, India",
  applyUrl: "https://boards.greenhouse.io/acme/jobs/1",
  description: "<p>You will use <b>SQL</b> and Excel.</p><ul><li>Dashboards</li></ul>",
};

describe("htmlToText", () => {
  it("strips markup, keeps paragraph and list breaks, decodes entities", () => {
    const t = htmlToText("<p>Tom &amp; Jerry</p><ul><li>One</li><li>Two</li></ul>");
    expect(t).toBe("Tom & Jerry\n\n- One\n- Two");
  });
  it("handles entity-escaped HTML (Greenhouse style) and never returns tags", () => {
    expect(htmlToText("&lt;p&gt;Hello &lt;b&gt;world&lt;/b&gt;&lt;/p&gt;")).toBe("Hello world");
  });
  it("drops script and style content", () => {
    expect(htmlToText("<style>p{}</style><script>alert(1)</script>Hi")).toBe("Hi");
  });
  it("is empty for empty input", () => {
    expect(htmlToText(null)).toBe("");
    expect(htmlToText("")).toBe("");
  });
});

describe("safeHttpUrl", () => {
  it("accepts http and https only", () => {
    expect(safeHttpUrl("https://a.com/x")).toBe("https://a.com/x");
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("data:text/html,hi")).toBeNull();
    expect(safeHttpUrl("not a url")).toBeNull();
    expect(safeHttpUrl("")).toBeNull();
  });
});

describe("normalizeJob", () => {
  it("cleans a normal job", () => {
    const j = normalizeJob(base, "full")!;
    expect(j.title).toBe("Senior Data Analyst");
    expect(j.descriptionText).toContain("SQL");
    expect(j.descriptionText).not.toMatch(/</);
    expect(j.display).toBe("full");
    expect(j.scamReason).toBeNull();
    expect(j.skillTokens.length).toBeGreaterThan(0);
    expect(j.skillTokens.every((t) => t === t.toLowerCase())).toBe(true);
  });
  it("drops entries that cannot be shown", () => {
    expect(normalizeJob({ ...base, title: " " }, "full")).toBeNull();
    expect(normalizeJob({ ...base, companyName: "" }, "full")).toBeNull();
    expect(normalizeJob({ ...base, sourceJobId: "" }, "full")).toBeNull();
    expect(normalizeJob({ ...base, applyUrl: "javascript:alert(1)" }, "full")).toBeNull();
  });
  it("never renders an excerpt-only source in full", () => {
    const long = "word ".repeat(2000);
    const j = normalizeJob({ ...base, description: long }, "excerpt")!;
    expect(j.display).toBe("excerpt");
    expect(j.descriptionText!.length).toBeLessThanOrEqual(EXCERPT_CHARS + 3);
  });
  it("validates country, currency and salary", () => {
    const j = normalizeJob({ ...base, countryCode: "in", currency: "inr", salaryMin: 900000, salaryMax: 500000 }, "full")!;
    expect(j.countryCode).toBe("IN");
    expect(j.currency).toBe("INR");
    expect([j.salaryMin, j.salaryMax]).toEqual([500000, 900000]); // swapped
    const bad = normalizeJob({ ...base, countryCode: "India", currency: "rupees", salaryMin: -5, salaryMax: 1e12 }, "full")!;
    expect(bad.countryCode).toBeNull();
    expect(bad.currency).toBeNull();
    expect(bad.salaryMin).toBeNull();
    expect(bad.salaryMax).toBeNull();
  });
});

describe("dedupeKey and slug", () => {
  it("matches the same job from two sources, ignoring case, punctuation and company suffix", () => {
    expect(dedupeKey("Acme Inc.", "Senior Data Analyst", "Pune, India")).toBe(dedupeKey("ACME", "senior  data-analyst", "pune india"));
    expect(dedupeKey("Acme", "Data Analyst", "Pune")).not.toBe(dedupeKey("Acme", "Data Analyst", "Delhi"));
  });
  it("builds title-company-id slugs that are url safe and different each time", () => {
    const a = makeSlug("Senior C++ Engineer!", "Acme & Sons");
    const b = makeSlug("Senior C++ Engineer!", "Acme & Sons");
    expect(a).toMatch(/^senior-c-engineer-acme-sons-[0-9a-f]{10}$/);
    expect(a).not.toBe(b);
    expect(makeSlug("日本語", "株式会社")).toMatch(/^job-[0-9a-f]{10}$/);
  });
});

describe("scamReason", () => {
  it("flags paid-to-apply and similar patterns", () => {
    expect(scamReason("Data entry", "A refundable security deposit is required")).toBeTruthy();
    expect(scamReason("Assistant", "Pay a registration fee to get started")).toBeTruthy();
    expect(scamReason("Assistant", "You will buy gift cards for clients")).toBeTruthy();
    expect(scamReason("Mystery shopper", "Easy work")).toBeTruthy();
    expect(scamReason("Earn $500 per day", "work from home, no experience")).toBeTruthy();
  });
  it("leaves ordinary postings alone", () => {
    expect(scamReason("Sales Executive", "We pay a competitive salary. Training provided. Payment processing experience helps.")).toBeNull();
    expect(scamReason("Finance Analyst", "Handle wire transfer reconciliations and gift card programme reporting")).toBeNull();
    expect(scamReason("Backend Engineer", "Build APIs in Node.js. Remote friendly. Fee-based billing system.")).toBeNull();
  });
});

describe("removalAllowed (the guard)", () => {
  it("allows normal removal, blocks failed or collapsed feeds", () => {
    expect(removalAllowed(0, 0)).toBe(true);
    expect(removalAllowed(10, 10)).toBe(true);
    expect(removalAllowed(10, 5)).toBe(true); // exactly half is allowed
    expect(removalAllowed(10, 4)).toBe(false); // dropped by more than half
    expect(removalAllowed(10, 0)).toBe(false);
  });
});
