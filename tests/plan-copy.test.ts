import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { PLAN_LIMITS } from "@/lib/limits";

// AI is Premium only since 18 Dec 2026: no page may promise a free try of the AI.
describe("free plan wording", () => {
  it("the free plan has no AI allowance", () => {
    expect(PLAN_LIMITS.free.maxAiWritingAssists).toBe(0);
    expect(PLAN_LIMITS.free.coverLetters).toBe(0);
  });
  it("pricing, Terms and the tool pages no longer promise free AI", () => {
    for (const f of [
      "app/pricing/page.tsx",
      "app/terms/page.tsx",
      "app/tools/bullet-writer/page.tsx",
      "app/tools/cover-letter-writer/page.tsx",
      "app/resume-checker/page.tsx",
      "app/cv-builder/page.tsx",
      "app/resume-builder-for-freshers/page.tsx",
      "app/about/page.tsx",
      "app/examples/[slug]/page.tsx",
      "app/privacy/page.tsx",
      "app/page.tsx",
      "app/signup/layout.tsx",
      "components/GuestResumeEditor.tsx",
      "components/checker/LandingCtas.tsx",
      "components/marketing/BulletWriterTool.tsx",
      "components/Footer.tsx",
      "lib/guides.ts",
      "lib/home-examples.ts",
      "lib/feature-pages.ts",
    ]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(
        /free try of|try the AI free|first one is free|first one free|first set is free|FREE_AI_TRY_LINE|FREE_AI_REWRITES|No account needed|Free AI|check my (law )?(resume|cv) for free|free ATS check|free (ATS|resume|CV) (CV )?checker|free score|Unlock AI/i,
      );
    }
  });

  // We sell Monthly and Every 3 months only, and the free plan has no AI to try.
  it("the refund policy and Terms do not promise a free Premium try or a yearly plan", () => {
    for (const f of ["app/refund-policy/page.tsx", "app/terms/page.tsx"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/every year|try every Premium feature/i);
    }
    expect(readFileSync("app/refund-policy/page.tsx", "utf8")).toContain(
      "try the free resume builder first",
    );
  });
});
