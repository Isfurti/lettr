/**
 * Where to send someone after they sign in or sign up, from the ?continue=
 * value on the login and signup pages. Only these fixed places, so the
 * parameter can't be used to send people to another site.
 */
export const JOB_ACTIONS = ["save", "tailor", "alert"] as const;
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

export function afterSignIn(next: string | null | undefined): string {
  // Back to the same job with the action ready. Built only from the checked parts, never from the raw value.
  const job = parseJobContinue(next);
  if (job) return `/jobs/${job.slug}?action=${job.action}`;
  if (next === "import") return "/dashboard?import=1";
  if (next === "pricing") return "/pricing";
  // Google/LinkedIn sign-in can't run code on the way back, so the dashboard
  // saves the guest's resume (e.g. from the free checker) when it sees this.
  if (next === "builder" || next === "export") return "/dashboard?draft=save";
  // Sent from the public feature pages (LinkedIn, interview, resignation, tracker).
  if (next === "linkedin") return "/dashboard/linkedin";
  if (next === "interview") return "/dashboard/interview";
  if (next === "tracker") return "/dashboard/applications";
  if (next === "resignation") return "/builder/new?tab=resignation-letter";
  return "/dashboard";
}
