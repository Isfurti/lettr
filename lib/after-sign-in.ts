/**
 * Where to send someone after they sign in or sign up, from the ?continue=
 * value on the login and signup pages. Only these fixed places, so the
 * parameter can't be used to send people to another site.
 */
// "match" is the "Your match" card: signing in brings the visitor back to the job, where the card now shows their match.
export const JOB_ACTIONS = ["save", "tailor", "alert", "match", "apply", "hide", "report"] as const;
export type JobAction = (typeof JOB_ACTIONS)[number];

// A job address as it is made (lib/jobs/normalize.ts makeSlug): lowercase words and digits joined by single hyphens.
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_SLUG = 160;

/** The ?continue= value for a job action: job:<slug>:<action>. Null when the slug or action is not valid. */
export function jobContinue(slug: string, action: string): string | null {
  return parseJobContinue(`job:${slug}:${action}`) ? `job:${slug}:${action}` : null;
}

/** Reads job:<slug>:<action> and nothing else. Anything that does not fit exactly gives null. */
export function parseJobContinue(next: string | null | undefined): { slug: string; action: JobAction } | null {
  if (typeof next !== "string" || next.length > MAX_SLUG + 16) return null;
  const m = /^job:([^:]+):([^:]+)$/.exec(next);
  if (!m) return null;
  const [, slug, action] = m;
  if (slug.length > MAX_SLUG || !SLUG.test(slug)) return null;
  if (!(JOB_ACTIONS as readonly string[]).includes(action)) return null;
  return { slug, action: action as JobAction };
}

// A profile address (lib/member-profile.ts newSlug): letters, digits, hyphen and underscore.
const PROFILE_SLUG = /^[A-Za-z0-9_-]{12,64}$/;

/** The ?continue= value for a member profile: profile:<slug>. Null when the slug is not valid. */
export function profileContinue(slug: string): string | null {
  return parseProfileContinue(`profile:${slug}`) ? `profile:${slug}` : null;
}

/** Reads profile:<slug> and nothing else. */
export function parseProfileContinue(next: string | null | undefined): { slug: string } | null {
  if (typeof next !== "string" || next.length > 80) return null;
  const m = /^profile:([^:]+)$/.exec(next);
  return m && PROFILE_SLUG.test(m[1]) ? { slug: m[1] } : null;
}

export function afterSignIn(next: string | null | undefined): string {
  // Back to the same job with the action ready. Built only from the checked parts, never from the raw value.
  const job = parseJobContinue(next);
  if (job) return `/jobs/${job.slug}?action=${job.action}`;
  const profile = parseProfileContinue(next);
  if (profile) return `/p/${profile.slug}`;
  if (next === "import") return "/dashboard?import=1";
  if (next === "pricing") return "/pricing";
  // Google/LinkedIn sign-in can't run code on the way back, so the dashboard
  // saves the guest's resume (e.g. from the free checker) when it sees this.
  if (next === "builder" || next === "export") return "/dashboard?draft=save";
  // Sent from the public feature pages (LinkedIn, interview, resignation, tracker).
  if (next === "linkedin") return "/dashboard/linkedin";
  if (next === "interview") return "/dashboard/interview";
  if (next === "tracker") return "/dashboard/applications";
  if (next === "alerts") return "/jobs/alerts";
  if (next === "search-profile") return "/dashboard/search-profile";
  if (next === "resignation") return "/builder/new?tab=resignation-letter";
  // Everyone else lands on Home: Suggested jobs, new jobs and the left-hand menu to the dashboard.
  return "/home";
}
