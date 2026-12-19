/**
 * Two things the job pages show and filter on that no feed states cleanly: how the job is worked (remote, hybrid,
 * on-site) and how much experience it asks for. Both are read from the title, the place and the description.
 * Each returns null when the text does not say, because a wrong label is worse than none.
 */

export type WorkMode = "remote" | "hybrid" | "onsite";
export type ExperienceLevel = "internship" | "fresher" | "1-3" | "3-5" | "5+";

export const WORK_MODES: WorkMode[] = ["remote", "hybrid", "onsite"];
export type JobType = "full-time" | "part-time" | "contract" | "internship";
export const JOB_TYPES: JobType[] = ["full-time", "part-time", "contract", "internship"];
export const JOB_TYPE_LABEL: Record<JobType, string> = {
  "full-time": "Full-time",
  "part-time": "Part-time",
  contract: "Contract",
  internship: "Internship",
};
export const EXPERIENCE_LEVELS: ExperienceLevel[] = ["fresher", "1-3", "3-5", "5+", "internship"];

export const WORK_MODE_LABEL: Record<WorkMode, string> = { remote: "Remote", hybrid: "Hybrid", onsite: "On-site" };
export const EXPERIENCE_LABEL: Record<ExperienceLevel, string> = {
  internship: "Internship",
  fresher: "Fresher",
  "1-3": "1–3 years",
  "3-5": "3–5 years",
  "5+": "5+ years",
};

/** How much of the description is read: the top of a post is where the role and the terms are. */
const READ_CHARS = 6000;

export function workModeOf(input: { title: string; locationText: string | null; remote: boolean; description: string | null }): WorkMode | null {
  const head = `${input.title}\n${input.locationText ?? ""}`;
  const body = (input.description ?? "").slice(0, READ_CHARS);
  // "Remote Sensing Analyst" and "Non-remote" are not remote jobs.
  const remoteWord = /(?<!\bnon[- ]?|\bnot |\bno )\bremote\b(?!\s*(sensing|monitoring|access|support|desktop|control|work(ing)? is not))/i;
  if (/\bhybrid\b/i.test(head)) return "hybrid";
  if (input.remote || remoteWord.test(head)) return "remote";
  // "Hybrid cloud" and "hybrid model" are technology words; only a clear statement about the role counts.
  if (/\b(this is a|this role is|this position is|this job is|we (are|follow) a)\s+hybrid\b|\bhybrid (work|working) (model|schedule|arrangement|setup|environment|policy)\b|\bhybrid (role|position)\b/i.test(body)) return "hybrid";
  if (/\bon[- ]?site\b|\bin[- ]office\b|\bin[- ]person\b/i.test(head)) return "onsite";
  if (/\b(this is an?|this role is|this position is) (fully )?(on[- ]?site|in[- ]office|in[- ]person)\b|\b(on[- ]?site|in[- ]office) (role|position|only)\b/i.test(body)) return "onsite";
  return null;
}

function bucketYears(min: number): ExperienceLevel {
  if (min <= 0) return "fresher";
  if (min <= 2) return "1-3";
  if (min <= 4) return "3-5";
  return "5+";
}

const NUM = String.raw`(?<![\d.])(\d{1,2})(?![\d.]\d)`;
const YEARS_BEFORE_EXPERIENCE = new RegExp(String.raw`${NUM}(?:\s*(?:-|–|—|to)\s*\d{1,2})?\s*\+?\s*(?:years?|yrs?)(?:\s+of)?(?:\s+[a-z-]+){0,3}\s+experience`, "gi");
const EXPERIENCE_BEFORE_YEARS = new RegExp(String.raw`experience[^.\n]{0,40}?${NUM}(?:\s*(?:-|–|—|to)\s*\d{1,2})?\s*\+?\s*(?:years?|yrs?)(?!\s*(?:old|of age))`, "gi");
// "At least 18 years old" is an age, not experience: the number must be tied to experience.
const MIN_YEARS = new RegExp(String.raw`(?:minimum|at least|min\.?)\s*(?:of\s*)?${NUM}\s*\+?\s*(?:years?|yrs?)(?!\s*(?:old|of age))(?:\s+(?:of\s+)?(?:[a-z-]+\s+){0,3}(?:experience|work|industry|professional|relevant))`, "gi");

const SENIOR = /\b(senior|sr\.?|principal|head of|director|vp|vice president|architect|team lead|tech(nical)? lead|lead (engineer|developer|analyst|designer|scientist|manager)|staff (engineer|software|scientist|designer))\b/i;
const JUNIOR = /\b(junior|jr\.?|associate)\b/i;

export function experienceLevelOf(input: { title: string; description: string | null }): ExperienceLevel | null {
  const title = input.title;
  const body = (input.description ?? "").slice(0, READ_CHARS);
  if (/\b(intern|interns|internship|internships)\b/i.test(title)) return "internship";
  if (/\b(fresher|freshers|entry[- ]level|new grad(uate)?s?|graduate (trainee|program(me)?|engineer|analyst)|campus hire|trainee)\b/i.test(title)) return "fresher";

  const senior = SENIOR.test(title);
  const junior = JUNIOR.test(title);
  // Years asked for: the first figure tied to experience in the post. Per-skill years ("1+ year with Kubernetes") come
  // later than the headline requirement, and the smallest figure would pick them up.
  const years: { at: number; n: number }[] = [];
  for (const re of [YEARS_BEFORE_EXPERIENCE, EXPERIENCE_BEFORE_YEARS, MIN_YEARS]) {
    re.lastIndex = 0;
    for (const m of body.matchAll(re)) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n < 40) years.push({ at: m.index ?? 0, n });
    }
  }
  if (years.length) {
    years.sort((a, b) => a.at - b.at);
    const n = years[0].n;
    // A senior title with a small figure means the figure is about something else: say nothing.
    if (senior && n < 3) return null;
    // A company's own age ("25 years of industry experience") is not a requirement.
    if (n > 15) return null;
    return bucketYears(n);
  }

  if (senior && junior) return null;
  if (senior) return "5+";
  if (junior) return "1-3";
  if (/\b(freshers?|entry[- ]level|new grads?)\b[^.\n]{0,40}\b(welcome|can apply|eligible|encouraged|apply)\b/i.test(body)) return "fresher";
  return null;
}

/**
 * Full-time, part-time, contract or internship. A wrong label is worse than none, so only the plainest statements count:
 * a type written as part of the title ("Data Analyst (Contract)", "Part-time Cashier"), a labelled field ("Employment type:
 * Contract"), or "This is a ... role". A word like "contract" or "intern" inside another job's name ("Contract Manager",
 * "Intern Program Coordinator") says nothing about this job. Every type found is collected, and when the text names two the
 * answer is null, because it is then not clear which one is meant. Null too when nothing is stated.
 */
export function jobTypeOf(input: { title: string; description: string | null }): JobType | null {
  const found = new Set<JobType>();
  const title = input.title;

  // Intern: not "Intern Program Coordinator" or "Recruiter, Internships", which are jobs about interns.
  if (/\binterns?(?:hips?)?\b(?!\s+(?:program|programme|coordinator|manager|recruit|mentor|supervisor|director|lead|success|experience))/i.test(title) && !/\brecruit/i.test(title)) found.add("internship");
  // Contract, temporary, freelance: a type only when it stands as the job's own terms (in brackets, after a dash or comma at the
  // end, "6-month contract", "contract-to-hire") or "Contract" opens a plain job title ("Contract Software Engineer"). "Freelance" or "Temporary" opening a title is not used: "Freelance Marketplace Engineer" is a job at a marketplace.
  const TITLE_NOUN = "(?:engineer|developer|programmer|designer|writer|editor|scientist|architect|tester|accountant)";
  if (
    /[([]\s*(?:contract(?:or)?|temporary|temp|freelance)\b[^)\]]*[)\]]/i.test(title) ||
    /[-–—,|:/]\s*(?:contract(?:or)?|temporary|freelance)(?:[- ]to[- ]hire)?\s*$/i.test(title) ||
    /\b\d{1,2}[- ]month\s+(?:contract|temporary)\b/i.test(title) ||
    /\bcontract[- ]to[- ]hire\b/i.test(title) ||
    new RegExp(String.raw`^\s*contract\s+(?:[\w+#./&-]+\s+){0,2}?${TITLE_NOUN}\b`, "i").test(title)
  ) {
    found.add("contract");
  }
  if (/\bpart[- ]?time\b/i.test(title)) found.add("part-time");
  if (/\bfull[- ]?time\b/i.test(title)) found.add("full-time");
  if (found.size === 1) return [...found][0];
  if (found.size > 1) return null;

  // Nothing in the title: a labelled field, or a sentence that is about this role.
  const body = (input.description ?? "").slice(0, READ_CHARS);
  const field = /\b(?:employment|job|position|work)\s+type\s*[:\-–]\s*(full[- ]?time|part[- ]?time|contract(?:or)?|temporary|internship|intern)\b/gi;
  for (const m of body.matchAll(field)) {
    const named = m[1].toLowerCase().replace(/[- ]/g, "");
    found.add(named.startsWith("full") ? "full-time" : named.startsWith("part") ? "part-time" : named.startsWith("intern") ? "internship" : "contract");
  }
  const about = String.raw`(?:this (?:is an?|role is an?|position is an?|job is an?)|the (?:role|position) is an?)`;
  const says = (what: string) => new RegExp(String.raw`${about}\s+(?:paid\s+|permanent\s+)?(?:\d{1,2}[- ]month\s+)?${what}\b`, "i").test(body);
  if (says("intern(?:ship)?")) found.add("internship");
  if (says("(?:contract|temporary|fixed[- ]term)")) found.add("contract");
  if (says("part[- ]?time")) found.add("part-time");
  if (says("full[- ]?time")) found.add("full-time");
  return found.size === 1 ? [...found][0] : null;
}
