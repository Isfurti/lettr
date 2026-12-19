import { describe, it, expect } from "vitest";
import {
  canCreateResume,
  pdfNeedsFooter,
  limitTier,
  canTrackJob,
  canUseAtsAnalyst,
  canUseInterviewPractice,
  FREE_PLAN_V2_FROM,
  canUseCoverLetterBuilder,
  canUseResignationLetterBuilder,
  canExportDocx,
  canExportToGoogleDrive,
  canUseAiWritingAssist,
  canUseAiAgent,
  canUseTemplate,
  PLAN_LIMITS,
} from "@/lib/limits";

describe("canCreateResume", () => {
  it("allows a free user with 0 resumes to create one", () => {
    expect(canCreateResume("free", 0).allowed).toBe(true);
  });

  it("blocks a free user who already has 1 resume", () => {
    const result = canCreateResume("free", 1);
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toMatch(/upgrade/i);
  });

  it("allows a pro user with many resumes to create more", () => {
    expect(canCreateResume("pro", 500).allowed).toBe(true);
  });
});

describe("PDF downloads", () => {
  it("gives every free user unlimited clean PDFs", () => {
    expect(pdfNeedsFooter("free", 0)).toBe(false);
    expect(pdfNeedsFooter("free", 500)).toBe(false);
    expect(pdfNeedsFooter("free_legacy", 500)).toBe(false);
  });
  it("never adds the line for Pro", () => {
    expect(pdfNeedsFooter("pro", 100000)).toBe(false);
  });
});

describe("limitTier", () => {
  it("puts accounts made before the change on the old free limits", () => {
    expect(limitTier({ plan: "free", created_at: "2026-09-01T00:00:00Z" })).toBe("free_legacy");
    expect(limitTier({ plan: "free", created_at: new Date(FREE_PLAN_V2_FROM.getTime() + 1000) })).toBe("free");
    expect(limitTier({ plan: "pro", created_at: "2026-01-01T00:00:00Z" })).toBe("pro");
    expect(limitTier(null)).toBe("free");
  });
});

describe("once-per-person free plan", () => {
  it("allows no AI feature at all (Premium only since 18 Dec 2026)", () => {
    expect(canUseCoverLetterBuilder("free", 0).allowed).toBe(false);
    expect(canUseAtsAnalyst("free", 0).allowed).toBe(false);
    expect(canUseInterviewPractice("free", "set", 0).allowed).toBe(false);
    expect(canUseInterviewPractice("free", "feedback", 0).allowed).toBe(false);
    expect(canUseAiWritingAssist("free", 0).allowed).toBe(false);
  });
  it("says to upgrade, not to wait for next month", () => {
    const r = canUseCoverLetterBuilder("free", 1);
    expect(r.allowed).toBe(false);
    if (!r.allowed) expect(r.reason).not.toMatch(/month/);
  });
  it("free members track up to 10 jobs, Pro as many as they like", () => {
    for (const tier of ["free", "free_legacy"] as const) {
      expect(canTrackJob(tier, 0).allowed).toBe(true);
      expect(canTrackJob(tier, 9).allowed).toBe(true);
      const full = canTrackJob(tier, 10);
      expect(full.allowed).toBe(false);
      if (!full.allowed) expect(full.reason).toMatch(/up to 10 jobs/);
    }
    expect(canTrackJob("pro", 499).allowed).toBe(true);
  });
});

describe("pro-only feature gates", () => {
  it("gives older free accounts no cover letters either (same rule for everyone since 18 Dec 2026)", () => {
    expect(canUseCoverLetterBuilder("free_legacy", 0).allowed).toBe(false);
  });
  it("allows cover letter builder on pro without a monthly limit", () => {
    expect(canUseCoverLetterBuilder("pro", 5000).allowed).toBe(true);
  });

  it("blocks resignation letter builder on free", () => {
    expect(canUseResignationLetterBuilder("free").allowed).toBe(false);
  });
  it("allows resignation letter builder on pro", () => {
    expect(canUseResignationLetterBuilder("pro").allowed).toBe(true);
  });

  it("blocks DOCX export on free", () => {
    expect(canExportDocx("free").allowed).toBe(false);
  });
  it("blocks Google Drive export on free", () => {
    expect(canExportToGoogleDrive("free").allowed).toBe(false);
  });
});

describe("canUseAiWritingAssist - lifetime cap, not a rate limit", () => {
  it("gives free users no AI rewrites (Premium only since 18 Dec 2026)", () => {
    expect(canUseAiWritingAssist("free", 0).allowed).toBe(false);
    expect(canUseAiWritingAssist("free_legacy", 0).allowed).toBe(false);
    expect(canUseAiWritingAssist("pro", 5000).allowed).toBe(true);
  });

  it("blocks a free user at exactly the lifetime cap", () => {
    const result = canUseAiWritingAssist("free", 3);
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toMatch(/upgrade/i);
  });

  it("blocks a free user well past the cap too - doesn't somehow re-allow at higher counts", () => {
    expect(canUseAiWritingAssist("free", 500).allowed).toBe(false);
  });

  it("never blocks a pro user, at any count", () => {
    expect(canUseAiWritingAssist("pro", 0).allowed).toBe(true);
    expect(canUseAiWritingAssist("pro", 100000).allowed).toBe(true);
  });
});

describe("canUseAiAgent - moved to Pro-only", () => {
  it("blocks free users", () => {
    const result = canUseAiAgent("free");
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toMatch(/premium/i);
  });

  it("allows pro users", () => {
    expect(canUseAiAgent("pro").allowed).toBe(true);
  });
});

describe("canUseTemplate - free tier limited to 2 templates", () => {
  it("allows free users to use Classic", () => {
    expect(canUseTemplate("free", "classic").allowed).toBe(true);
  });

  it("allows free users to use Modern", () => {
    expect(canUseTemplate("free", "modern").allowed).toBe(true);
  });

  it("blocks free users from Pro-only templates", () => {
    const result = canUseTemplate("free", "sidebar");
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toMatch(/premium/i);
  });

  it("blocks free users from every non-free template, not just one example", () => {
    for (const t of ["compact", "bold", "sidebar", "minimal", "executive", "technical", "timeline", "elegant"]) {
      expect(canUseTemplate("free", t).allowed).toBe(false);
    }
  });

  it("allows pro users to use any template, including the free ones", () => {
    expect(canUseTemplate("pro", "classic").allowed).toBe(true);
    expect(canUseTemplate("pro", "sidebar").allowed).toBe(true);
    expect(canUseTemplate("pro", "elegant").allowed).toBe(true);
  });

  it("blocks an unknown/invalid template id for free users rather than defaulting to allowed", () => {
    expect(canUseTemplate("free", "not-a-real-template").allowed).toBe(false);
  });
});

import { canUseAiToday, DAILY_LIMITS } from "@/lib/limits";
import { dayStartIST } from "@/lib/ai-costs";

describe("daily AI limits", () => {
  it("allows use under the feature limit and the daily total", () => {
    expect(canUseAiToday("pro", "rewrite", 0, 0).allowed).toBe(true);
    expect(canUseAiToday("pro", "rewrite", DAILY_LIMITS.pro.rewrite - 1, 10).allowed).toBe(true);
  });
  it("stops at the feature's daily limit", () => {
    const r = canUseAiToday("pro", "cover_letter", DAILY_LIMITS.pro.cover_letter, 10);
    expect(r.allowed).toBe(false);
    if (!r.allowed) expect(r.reason).toMatch(/today's limit of \d+ cover letters/);
  });
  it("stops at the all-AI daily total even if one feature has room", () => {
    const r = canUseAiToday("pro", "rewrite", 0, DAILY_LIMITS.pro.total);
    expect(r.allowed).toBe(false);
    if (!r.allowed) expect(r.reason).toMatch(/AI requests/);
  });
  it("resets at midnight India time", () => {
    // 10 Oct 2026, 02:00 IST = 9 Oct 20:30 UTC -> day starts 9 Oct 18:30 UTC
    expect(dayStartIST(new Date("2026-10-09T20:30:00Z")).toISOString()).toBe("2026-10-09T18:30:00.000Z");
    expect(dayStartIST(new Date("2026-10-09T18:00:00Z")).toISOString()).toBe("2026-10-08T18:30:00.000Z");
  });
});

describe("AI is Premium only (18 Dec 2026)", () => {
  it("gives both free plans 0 of every AI allowance, and 0 in every daily AI cap", () => {
    for (const tier of ["free", "free_legacy"] as const) {
      const L = PLAN_LIMITS[tier];
      expect([L.maxAiWritingAssists, L.coverLetters, L.interviewSets, L.interviewFeedback, L.atsAnalyst, L.aiFixes, L.tailor, L.linkedin, L.fresherBullets, L.followUp]).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      expect(L.aiAgent).toBe(false);
      expect(Object.values(DAILY_LIMITS[tier]).every((n) => n === 0)).toBe(true);
    }
  });
  it("says Premium, not 'you've used your free…', when a free member reaches for AI", () => {
    for (const r of [
      canUseAiWritingAssist("free", 0),
      canUseCoverLetterBuilder("free", 0),
      canUseAtsAnalyst("free", 0),
      canUseInterviewPractice("free_legacy", "set", 0),
    ]) {
      expect(r.allowed).toBe(false);
      if (!r.allowed) {
        expect(r.reason).toMatch(/part of Premium/);
        expect(r.reason).not.toMatch(/used your/);
      }
    }
  });
  it("lets only Premium use import, the resume checker and example resumes", () => {
    for (const f of ["import", "checker", "example"] as const) {
      expect(canUsePremiumAi("pro", f).allowed).toBe(true);
      expect(canUsePremiumAi("free", f).allowed).toBe(false);
      expect(canUsePremiumAi("free_legacy", f).allowed).toBe(false);
    }
  });
});

import { canUseTailor, canUsePremiumAi } from "@/lib/limits";

describe("tailor allowance", () => {
  it("Pro only: blocked on both free tiers, 100 a month on Pro", () => {
    expect(canUseTailor("free", 0).allowed).toBe(false);
    expect(canUseTailor("free_legacy", 0).allowed).toBe(false);
    expect(canUseTailor("pro", 99).allowed).toBe(true);
    expect(canUseTailor("pro", 100).allowed).toBe(false);
  });
  it("the blocked message carries no price text", () => {
    const r = canUseTailor("free", 0);
    expect(r.allowed ? "" : r.reason).not.toMatch(/₹|\$\d|per month/i);
  });
});
