import { isTemplateFree } from "./templates";
import { agentMonthlyCap, nextResetLabel } from "./ai-costs";

export type Plan = "free" | "pro";

/**
 * Which set of limits applies. "free" is today's free plan: each AI feature
 * once per person, for life. "free_legacy" is for free accounts made before
 * the change, who keep the monthly allowances they signed up with.
 */
export type LimitTier = "free" | "free_legacy" | "pro";

/** Free accounts created from this moment get the once-per-person free plan. */
export const FREE_PLAN_V2_FROM = new Date("2026-10-07T12:00:00Z");

export function limitTier(user: { plan?: string | null; created_at?: string | Date | null } | null | undefined): LimitTier {
  if (user?.plan === "pro") return "pro";
  if (user?.created_at && new Date(user.created_at) < FREE_PLAN_V2_FROM) return "free_legacy";
  return "free";
}

/** "lifetime" = once per person; "month" = resets on the 1st (India time). */
export type UsagePeriod = "lifetime" | "month";

type Limits = {
  period: UsagePeriod;
  maxResumes: number;
  /** PDFs without the small "Made with Lettr" line. Every plan now gets unlimited clean PDFs. */
  cleanPdfDownloads: number;
  maxAiWritingAssists: number; // always lifetime - see incrementAiWritingAssistCount
  aiAgent: boolean;
  coverLetters: number;
  interviewSets: number;
  interviewFeedback: number;
  atsAnalyst: number;
  /** AI fixes for accuracy tips (the rule-based fixes are free and unlimited). Premium only (0 on free plans). */
  aiFixes: number;
  /** Tailor-to-a-job tries. Premium only (0 on free plans), as is saving a tailored version. */
  tailor: number;
  /** LinkedIn optimiser runs (headline, About, experience). Premium only (0 on free plans). The score and tips are free and unlimited. */
  linkedin: number;
  /** Follow-up email drafts for a job in Applied. Premium only (0 on free plans). */
  followUp: number;
  /** Fresher bullet drafts (guided prompts for students and first jobs). Premium only (0 on free plans). */
  fresherBullets: number;
  /** Missing keywords shown from a job post; the rest are blurred. */
  keywordsShown: number;
  trackedJobs: number;
  /** Saved job searches that email new jobs. */
  jobAlerts: number;
  /** New Suggested jobs per day (resets at midnight India time). */
  suggestedPerDay: number;
  resignationLetterBuilder: boolean;
  docxExport: boolean;
  googleDriveExport: boolean;
};

/** Free members track up to 10 jobs; Premium is unlimited (decided 15 Dec, release 1 spec). */
export const FREE_TRACKED_JOBS = 10;

/** Free members get 5 new Suggested jobs a day; Premium has no limit (decided 15 Dec, release 1 spec). */
export const FREE_SUGGESTED_PER_DAY = 5;

/** Free members keep up to 5 job alerts; Premium is unlimited (release 1 spec). */
export const FREE_JOB_ALERTS = 5;

export const PLAN_LIMITS: Record<LimitTier, Limits> = {
  // Every AI feature is Premium only (decided 18 Dec 2026), so the AI allowances on both free tiers are 0.
  free: {
    period: "lifetime",
    maxResumes: 1,
    cleanPdfDownloads: Infinity,
    maxAiWritingAssists: 0,
    aiAgent: false,
    coverLetters: 0,
    interviewSets: 0,
    interviewFeedback: 0,
    atsAnalyst: 0,
    aiFixes: 0,
    tailor: 0,
    linkedin: 0,
    followUp: 0,
    fresherBullets: 0,
    keywordsShown: 3,
    trackedJobs: FREE_TRACKED_JOBS,
    jobAlerts: FREE_JOB_ALERTS,
    suggestedPerDay: FREE_SUGGESTED_PER_DAY,
    resignationLetterBuilder: false,
    docxExport: false,
    googleDriveExport: false,
  },
  free_legacy: {
    period: "month",
    maxResumes: 1,
    cleanPdfDownloads: Infinity,
    maxAiWritingAssists: 0,
    aiAgent: false,
    coverLetters: 0,
    interviewSets: 0,
    interviewFeedback: 0,
    atsAnalyst: 0,
    aiFixes: 0,
    tailor: 0,
    linkedin: 0,
    followUp: 0,
    fresherBullets: 0,
    keywordsShown: Infinity,
    trackedJobs: FREE_TRACKED_JOBS,
    jobAlerts: FREE_JOB_ALERTS,
    suggestedPerDay: FREE_SUGGESTED_PER_DAY,
    resignationLetterBuilder: false,
    docxExport: false,
    googleDriveExport: false,
  },
  pro: {
    period: "month",
    maxResumes: Infinity,
    cleanPdfDownloads: Infinity,
    maxAiWritingAssists: Infinity,
    aiAgent: true,
    // Fair use: generous, but bounded (each is a small, cheap AI call).
    coverLetters: Infinity,
    interviewSets: 40,
    interviewFeedback: 300,
    atsAnalyst: 100,
    aiFixes: 100,
    tailor: 100,
    linkedin: 100,
    followUp: 100,
    fresherBullets: Infinity,
    keywordsShown: Infinity,
    trackedJobs: Infinity,
    jobAlerts: Infinity,
    suggestedPerDay: Infinity,
    resignationLetterBuilder: true,
    docxExport: true,
    googleDriveExport: true,
  },
};

export type LimitCheck = { allowed: true } | { allowed: false; reason: string };

/** What a Free member is told when they reach for an AI feature. Every AI feature is Premium only (decided 18 Dec 2026). */
export const PREMIUM_AI_REASON = {
  rewrite: "AI rewriting is part of Premium. Upgrade to Premium to use it.",
  coverLetter: "AI cover letters are part of Premium. Upgrade to Premium to write one.",
  interview: "Interview practice with AI feedback is part of Premium. Upgrade to Premium to use it.",
  atsAnalyst: "The AI analyst is part of Premium. Upgrade to Premium to use it. Your ATS score stays free.",
  import: "Importing a resume uses AI, which is part of Premium. Upgrade to Premium, or build your resume here by hand.",
  checker: "The resume checker uses AI, which is part of Premium. Upgrade to Premium to check a resume.",
  example: "AI example resumes are part of Premium. Upgrade to Premium to make one.",
} as const;

/** For AI features with no allowance of their own (import, the resume checker, examples): Premium or nothing. */
export function canUsePremiumAi(tier: LimitTier, feature: keyof typeof PREMIUM_AI_REASON): LimitCheck {
  if (tier === "pro") return { allowed: true };
  return { allowed: false, reason: PREMIUM_AI_REASON[feature] };
}

/** "1 free" / "3 a month" style wording for an allowance. */
export function allowanceLabel(n: number, period: UsagePeriod): string {
  if (!Number.isFinite(n)) return "Unlimited";
  return period === "lifetime" ? `${n} free` : `${n} a month`;
}

/** The end of a "you've used it" message: when more arrive, or how to get more. */
function moreLine(tier: LimitTier, now: Date): string {
  if (tier === "free") return "Upgrade to Premium to keep going.";
  if (tier === "free_legacy") return `More on ${nextResetLabel(now)}, or upgrade to Premium for many more.`;
  return `They reset on ${nextResetLabel(now)}.`;
}

export function canCreateResume(tier: LimitTier, currentResumeCount: number): LimitCheck {
  const limit = PLAN_LIMITS[tier].maxResumes;
  if (currentResumeCount < limit) return { allowed: true };
  return {
    allowed: false,
    reason: `Free plan is limited to ${limit} resume${limit === 1 ? "" : "s"}. Upgrade to Premium for unlimited resumes.`,
  };
}

/** Whether a PDF gets the "Made with Lettr" line. All plans have unlimited clean PDFs, so this is false today. */
export function pdfNeedsFooter(tier: LimitTier, downloadsSoFar: number): boolean {
  return downloadsSoFar >= PLAN_LIMITS[tier].cleanPdfDownloads;
}

export function canUseAiWritingAssist(tier: LimitTier, currentCount: number): LimitCheck {
  const limit = PLAN_LIMITS[tier].maxAiWritingAssists;
  if (currentCount < limit) return { allowed: true };
  if (limit === 0) return { allowed: false, reason: PREMIUM_AI_REASON.rewrite };
  return {
    allowed: false,
    reason: `You've used your ${limit} free AI rewrites. Upgrade to Premium for unlimited AI bullet and summary rewriting.`,
  };
}

export function canUseAiAgent(tier: LimitTier): LimitCheck {
  if (PLAN_LIMITS[tier].aiAgent) return { allowed: true };
  return { allowed: false, reason: "The AI Resume Agent is a Premium feature. Upgrade to unlock it." };
}

export function canUseTemplate(tier: LimitTier, templateId: string): LimitCheck {
  if (tier === "pro") return { allowed: true };
  if (isTemplateFree(templateId)) return { allowed: true };
  return {
    allowed: false,
    reason: "This template is a Premium feature. Upgrade to unlock every template, or switch to Classic or Modern.",
  };
}

/** Reused letters don't count. */
export function canUseCoverLetterBuilder(tier: LimitTier, used = 0, now = new Date()): LimitCheck {
  const { coverLetters: limit } = PLAN_LIMITS[tier];
  if (used < limit) return { allowed: true };
  if (limit === 0) return { allowed: false, reason: PREMIUM_AI_REASON.coverLetter };
  return {
    allowed: false,
    reason:
      tier === "free"
        ? "You've used your free cover letter. Upgrade to Premium for unlimited letters from our best writing model."
        : `You've written your ${limit} free cover letters this month. ${moreLine(tier, now)}`,
  };
}

/** Fair-use cap on AI Agent messages per month, by price region. */
export function canSendAgentMessage(
  tier: string | null | undefined,
  usedThisMonth: number,
  now = new Date()
): LimitCheck & { limit: number } {
  const limit = agentMonthlyCap(tier);
  if (usedThisMonth < limit) return { allowed: true, limit };
  return {
    allowed: false,
    limit,
    reason: `You've used this month's ${limit} AI Agent messages (our fair-use limit). They reset on ${nextResetLabel(now)}. You can still edit, rewrite bullets and use every other Premium feature.`,
  };
}

export function canUseResignationLetterBuilder(tier: LimitTier): LimitCheck {
  if (PLAN_LIMITS[tier].resignationLetterBuilder) return { allowed: true };
  return { allowed: false, reason: "The resignation letter builder is a Premium feature. Upgrade to unlock it." };
}

export function canExportDocx(tier: LimitTier): LimitCheck {
  if (PLAN_LIMITS[tier].docxExport) return { allowed: true };
  return { allowed: false, reason: "DOCX export is a Premium feature. Upgrade to unlock it." };
}

export function canExportToGoogleDrive(tier: LimitTier): LimitCheck {
  if (PLAN_LIMITS[tier].googleDriveExport) return { allowed: true };
  return { allowed: false, reason: "Google Drive export is a Premium feature. Upgrade to unlock it." };
}

/** Interview practice: new question sets and answer feedback. */
export function canUseInterviewPractice(
  tier: LimitTier,
  kind: "set" | "feedback",
  used: number,
  now = new Date()
): LimitCheck & { limit: number } {
  const limit = kind === "set" ? PLAN_LIMITS[tier].interviewSets : PLAN_LIMITS[tier].interviewFeedback;
  if (used < limit) return { allowed: true, limit };
  if (limit === 0) return { allowed: false, limit, reason: PREMIUM_AI_REASON.interview };
  if (tier === "free") {
    return {
      allowed: false,
      limit,
      reason:
        kind === "set"
          ? "You've used your free practice interview. Upgrade to Premium for 40 a month."
          : "You've used the free feedback on your practice interview. Upgrade to Premium for feedback on every answer.",
    };
  }
  const what = kind === "set" ? `${limit} practice interviews` : `${limit} answer reviews`;
  return {
    allowed: false,
    limit,
    reason:
      tier === "free_legacy"
        ? `You've used this month's ${what} on the free plan. ${moreLine(tier, now)}`
        : `You've used this month's ${what} (our fair-use limit). ${moreLine(tier, now)}`,
  };
}

/** The AI part of the ATS score analyst (the instant score itself is free and unlimited). */
export function canUseAtsAnalyst(tier: LimitTier, used: number, now = new Date()): LimitCheck & { limit: number } {
  const limit = PLAN_LIMITS[tier].atsAnalyst;
  if (used < limit) return { allowed: true, limit };
  if (limit === 0) return { allowed: false, limit, reason: PREMIUM_AI_REASON.atsAnalyst };
  return {
    allowed: false,
    limit,
    reason:
      tier === "free"
        ? "You've used your free analyst review. Upgrade to Premium for 100 a month."
        : tier === "free_legacy"
          ? `You've used this month's ${limit} free analyst reviews. ${moreLine(tier, now)}`
          : `You've used this month's ${limit} analyst reviews (our fair-use limit). ${moreLine(tier, now)}`,
  };
}

/** AI fixes: Premium only (100 a month, fair use). */
export function canUseAiFix(tier: LimitTier, used: number, now = new Date()): LimitCheck & { limit: number } {
  const limit = PLAN_LIMITS[tier].aiFixes;
  if (used < limit) return { allowed: true, limit };
  if (limit === 0) return { allowed: false, limit, reason: "AI fixing is a Premium feature. Upgrade to Premium to use it." };
  return {
    allowed: false,
    limit,
    reason:
      tier === "free"
        ? "You've used your free AI fix. Upgrade to Premium to keep going."
        : tier === "free_legacy"
          ? `You've used this month's ${limit} AI fixes on the free plan. ${moreLine(tier, now)}`
          : `You've used this month's ${limit} AI fixes (our fair-use limit). ${moreLine(tier, now)}`,
  };
}

/** Tailor to a job: Premium only (100 a month, fair use). */
export function canUseTailor(tier: LimitTier, used: number, now = new Date()): LimitCheck & { limit: number } {
  const limit = PLAN_LIMITS[tier].tailor;
  if (used < limit) return { allowed: true, limit };
  if (limit === 0) return { allowed: false, limit, reason: "Tailoring to a job is a Premium feature. Upgrade to Premium to use it." };
  return {
    allowed: false,
    limit,
    reason:
      tier === "free"
        ? "You've used your free job tailoring. Upgrade to Premium to keep going."
        : tier === "free_legacy"
          ? `You've used this month's ${limit} job tailorings on the free plan. ${moreLine(tier, now)}`
          : `You've used this month's ${limit} job tailorings (our fair-use limit). ${moreLine(tier, now)}`,
  };
}

/** LinkedIn optimiser: Premium only (100 a month, fair use). */
export function canUseLinkedin(tier: LimitTier, used: number, now = new Date()): LimitCheck & { limit: number } {
  const limit = PLAN_LIMITS[tier].linkedin;
  if (used < limit) return { allowed: true, limit };
  if (limit === 0) return { allowed: false, limit, reason: "The LinkedIn rewrite is a Premium feature. Upgrade to Premium to use it." };
  return {
    allowed: false,
    limit,
    reason:
      tier === "free"
        ? "You've used your free LinkedIn rewrite. Upgrade to Premium to keep going."
        : tier === "free_legacy"
          ? `You've used this month's ${limit} LinkedIn rewrites on the free plan. ${moreLine(tier, now)}`
          : `You've used this month's ${limit} LinkedIn rewrites (our fair-use limit). ${moreLine(tier, now)}`,
  };
}

/** Follow-up email drafts: Premium only (100 a month, fair use). */
export function canUseFollowUp(tier: LimitTier, used: number, now = new Date()): LimitCheck & { limit: number } {
  const limit = PLAN_LIMITS[tier].followUp;
  if (used < limit) return { allowed: true, limit };
  if (limit === 0) return { allowed: false, limit, reason: "Follow-up email drafts are a Premium feature. Upgrade to Premium to use them." };
  return { allowed: false, limit, reason: `You've used this month's ${limit} follow-up drafts (our fair-use limit). ${moreLine(tier, now)}` };
}

/** Fresher bullet drafts: Premium only (unlimited, the daily fair-use cap still applies). */
export function canUseFresherBullets(tier: LimitTier, used: number, now = new Date()): LimitCheck & { limit: number } {
  const limit = PLAN_LIMITS[tier].fresherBullets;
  if (used < limit) return { allowed: true, limit };
  if (limit === 0) return { allowed: false, limit, reason: "Bullet drafting is a Premium feature. Upgrade to Premium to use it." };
  return {
    allowed: false,
    limit,
    reason:
      tier === "free"
        ? "You've used your free bullet drafts. Upgrade to Premium to keep going."
        : `You've used this month's ${limit} bullet drafts on the free plan. ${moreLine(tier, now)}`,
  };
}

export function canTrackJob(tier: LimitTier, tracked: number): LimitCheck {
  const limit = PLAN_LIMITS[tier].trackedJobs;
  if (tracked < limit) return { allowed: true };
  return {
    allowed: false,
    reason: `The free plan tracks up to ${limit} jobs. Remove one, or upgrade to Premium to track as many as you like.`,
  };
}

/**
 * Daily fair-use limits on AI, per account, reset at midnight India time.
 * They stop one account (or a script) from running up the AI bill in a
 * single day. Normal use never gets near them. The free plan's own
 * once-per-person allowances still apply on top.
 */
export type DailyFeature =
  | "agent"
  | "rewrite"
  | "cover_letter"
  | "resignation_letter"
  | "ats_analyst"
  | "interview"
  | "interview_feedback"
  | "import"
  | "fresher_bullet"
  | "fix"
  | "tailor"
  | "linkedin"
  | "example";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "Try the AI free: 3 rewrites, 1 cover letter, 1 ATS review and 1 practice interview", from the real free limits. */
export const FREE_AI_TRY_LINE = (() => {
  const f = PLAN_LIMITS.free;
  return `Try the AI free: ${plural(f.maxAiWritingAssists, "rewrite")}, ${plural(f.coverLetters, "cover letter")}, ${plural(f.atsAnalyst, "ATS review")} and ${plural(f.interviewSets, "practice interview")}`;
})();

/** Where the AI fair-use limits are explained (the pricing FAQ). */
export const FAIR_USE_HREF = "/pricing#fair-use";

export const DAILY_FEATURE_LABELS: Record<DailyFeature, string> = {
  agent: "AI Agent messages",
  rewrite: "AI rewrites",
  cover_letter: "cover letters",
  resignation_letter: "resignation letters",
  ats_analyst: "ATS analyst reviews",
  interview: "practice interviews",
  interview_feedback: "answer reviews",
  import: "resume imports",
  fresher_bullet: "bullet drafts",
  fix: "AI fixes",
  tailor: "job tailoring",
  linkedin: "LinkedIn rewrites",
  example: "example resumes",
};

export const DAILY_LIMITS: Record<LimitTier, Record<DailyFeature, number> & { total: number }> = {
  // No AI on the free plans (Premium only since 18 Dec 2026).
  free: {
    agent: 0,
    rewrite: 0,
    cover_letter: 0,
    resignation_letter: 0,
    ats_analyst: 0,
    interview: 0,
    interview_feedback: 0,
    import: 0,
    fresher_bullet: 0,
    fix: 0,
    tailor: 0,
    linkedin: 0,
    example: 0,
    total: 0,
  },
  free_legacy: {
    agent: 0,
    rewrite: 0,
    cover_letter: 0,
    resignation_letter: 0,
    ats_analyst: 0,
    interview: 0,
    interview_feedback: 0,
    import: 0,
    fresher_bullet: 0,
    fix: 0,
    tailor: 0,
    linkedin: 0,
    example: 0,
    total: 0,
  },
  pro: {
    agent: 40,
    rewrite: 60,
    cover_letter: 10,
    resignation_letter: 5,
    ats_analyst: 10,
    interview: 5,
    interview_feedback: 40,
    import: 10,
    fresher_bullet: 60,
    fix: 20,
    tailor: 10,
    linkedin: 5,
    example: 10,
    total: 150,
  },
};

/** Checks one feature's daily limit and the all-AI daily total. */
export function canUseAiToday(
  tier: LimitTier,
  feature: DailyFeature,
  usedFeatureToday: number,
  usedAllToday: number
): LimitCheck & { limit: number } {
  const limits = DAILY_LIMITS[tier];
  const limit = limits[feature];
  if (usedFeatureToday >= limit) {
    return {
      allowed: false,
      limit,
      reason: `You've reached today's limit of ${limit} ${DAILY_FEATURE_LABELS[feature]}. It resets at midnight (India time).`,
    };
  }
  if (usedAllToday >= limits.total) {
    return {
      allowed: false,
      limit: limits.total,
      reason: `You've reached today's limit of ${limits.total} AI requests. It resets at midnight (India time). Everything else in Lettr still works.`,
    };
  }
  return { allowed: true, limit };
}
