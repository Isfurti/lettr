import { describe, it, expect } from "vitest";
import { buildProof, floorLabel, PROOF_MIN_RESUMES } from "@/lib/proof";
import { pickTemplates } from "@/lib/template-picker";
import { TEMPLATE_IDS, isTemplateFree } from "@/lib/templates";
import { EXAMPLES } from "@/lib/examples";
import { findExamples, queryTokens } from "@/lib/example-finder";
import { analyzeAts } from "@/lib/ats-analyst";
import { SAMPLE_RESUME } from "@/lib/sample-resume";

describe("proof line", () => {
  it("shows nothing until a figure is big enough", () => {
    expect(buildProof(PROOF_MIN_RESUMES - 1, { total: 4, avgRating: 5 })).toEqual({ resumes: null, rating: null });
  });
  it("rounds down, never up", () => {
    expect(floorLabel(137)).toBe("100+");
    expect(floorLabel(1299)).toBe("1,200+");
    expect(floorLabel(12999)).toBe("12,000+");
    expect(buildProof(250, { total: 6, avgRating: 4.66 }).rating).toEqual({ avg: "4.6", total: 6 });
    expect(buildProof(250, { total: 5, avgRating: 4.96 }).rating?.avg).toBe("4.9");
    expect(buildProof(250, { total: 5, avgRating: 5 }).rating?.avg).toBe("5.0");
  });
});

describe("template picker", () => {
  it("always gives two valid, different templates", () => {
    for (const stage of ["fresher", "experienced", "senior"] as const)
      for (const field of ["tech", "business", "creative", "academic"] as const)
        for (const priority of ["safe", "stand-out"] as const) {
          const picks = pickTemplates(stage, field, priority);
          expect(picks).toHaveLength(2);
          expect(picks[0].id).not.toBe(picks[1].id);
          for (const p of picks) expect(TEMPLATE_IDS).toContain(p.id);
        }
  });
  it("always includes a free template", () => {
    for (const stage of ["fresher", "experienced", "senior"] as const)
      for (const field of ["tech", "business", "creative", "academic"] as const)
        for (const priority of ["safe", "stand-out"] as const)
          expect(pickTemplates(stage, field, priority).some((p) => isTemplateFree(p.id))).toBe(true);
  });
  it("puts the Fresher template first for a safe fresher choice", () => {
    expect(pickTemplates("fresher", "business", "safe")[0].id).toBe("fresher");
  });
});

describe("example finder", () => {
  it("ignores filler words", () => {
    expect(queryTokens("a resume for BCom fresher in Meerut")).toEqual(["bcom", "fresher", "meerut"]);
  });
  it("returns null for an empty search so everything shows", () => {
    expect(findExamples(EXAMPLES, "  the resume ")).toBeNull();
  });
  it("finds a BCom fresher example first", () => {
    const hit = findExamples(EXAMPLES, "bcom fresher")!;
    expect(hit.complete).toBe(true);
    expect(hit.results[0].example.slug).toBe("bcom-fresher-accounts");
  });
  it("returns nothing for nonsense", () => {
    expect(findExamples(EXAMPLES, "zzzqqq")!.results).toEqual([]);
  });
  it("does not match on small words inside other titles", () => {
    expect(findExamples(EXAMPLES, "therapist")!.results.map((r) => r.example.title)).not.toContain("Software Engineer (USA)");
    const android = findExamples(EXAMPLES, "android developer")!;
    expect(android.results.map((r) => r.example.title).join("|")).not.toMatch(/Quantity/);
  });
  it("says so when only some words match", () => {
    const hit = findExamples(EXAMPLES, "nurse zzzqqq")!;
    expect(hit.results.length).toBeGreaterThan(0);
    expect(hit.complete).toBe(false);
  });
});

describe("country rules added to the ATS analyst", () => {
  const ids = (r: ReturnType<typeof analyzeAts>) => r.categories.flatMap((c) => c.checks.map((k) => k.id));
  const india = { ...SAMPLE_RESUME, customization: { market: "IN" as const } };
  it("flags date of birth for India", () => {
    const r = analyzeAts({ ...india, contact: { ...india.contact, dateOfBirth: "01/02/1990" } }, "classic");
    expect(ids(r)).toContain("personal-in");
  });
  it("does not flag India when there is nothing to remove", () => {
    expect(ids(analyzeAts(india, "classic"))).not.toContain("personal-in");
  });
  it("flags 'references available on request' for the US, UK and India but not unset", () => {
    const withRef = { ...SAMPLE_RESUME, summary: `${SAMPLE_RESUME.summary} References available on request.` };
    for (const m of ["US", "UK", "IN"] as const)
      expect(ids(analyzeAts({ ...withRef, customization: { market: m } }, "classic"))).toContain("references");
    expect(ids(analyzeAts(withRef, "classic"))).not.toContain("references");
  });
  it("flags school marks for experienced Indian resumes only", () => {
    const withSchool = {
      ...india,
      education: [...india.education, { id: "s1", school: "CBSE", degree: "Class 12", startDate: "2010", endDate: "2012" }],
    };
    const experienced = {
      ...withSchool,
      experience: [{ ...withSchool.experience[0], startDate: "Jan 2012", endDate: "Present" }],
    };
    expect(ids(analyzeAts(experienced, "classic"))).toContain("school-marks");
    const fresher = { ...withSchool, experience: [{ ...withSchool.experience[0], startDate: "Jan 2025", endDate: "Present" }] };
    expect(ids(analyzeAts(fresher, "classic"))).not.toContain("school-marks");
  });
  it("advice-only checks never change the score", () => {
    const clean = analyzeAts(india, "classic");
    const noisy = analyzeAts(
      { ...india, contact: { ...india.contact, dateOfBirth: "01/02/1990" }, summary: `${india.summary} References available on request.` },
      "classic",
    );
    expect(ids(noisy)).toContain("personal-in");
    expect(noisy.overall).toBe(clean.overall);
  });
});
