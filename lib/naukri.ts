import { extractKeywords, keywordInText } from "./ats-score";

/**
 * Free, rule-based review of a Naukri profile. It runs in the browser, uses no AI and stores nothing.
 *
 * Naukri publishes no length limits for the headline, summary or skills, so none are invented here.
 * What Naukri does say (add a headline and a summary, fill both key skills and IT skills, complete
 * the profile) is in NAUKRI_TIPS. The checks in naukriScore are Lettr's own advice, and the page
 * says so.
 */

export type NaukriInput = { headline: string; summary: string; skills: string; targetRole: string };
export const EMPTY_NAUKRI: NaukriInput = { headline: "", summary: "", skills: "", targetRole: "" };

export type NaukriReason = { ok: boolean; text: string; points: number; max: number };
export type NaukriScore = { score: number; reasons: NaukriReason[] };

export const NAUKRI_CAPS = { headline: 300, summary: 3000, skills: 2000, targetRole: 120 } as const;

const YEARS = /\b\d{1,2}\s*\+?\s*(?:years?|yrs?)\b|\b(?:fresher|graduate|intern|trainee)\b/i;
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const skillList = (s: string) => s.split(/[,\n;•]+/).map((x) => x.trim()).filter(Boolean);

export function naukriScore(i: NaukriInput): NaukriScore {
  const reasons: NaukriReason[] = [];
  const add = (ok: boolean, max: number, good: string, bad: string, partial = 0) => {
    reasons.push({ ok, text: ok ? good : bad, points: ok ? max : Math.min(partial, max), max });
  };
  const h = i.headline.trim();
  const sum = i.summary.trim();
  const skills = skillList(i.skills);
  const roleWords = extractKeywords(i.targetRole, 5);

  add(h.length > 0, 15, "You have a resume headline.", "Add a resume headline. Recruiters scan it first.");
  add(
    roleWords.length > 0 && roleWords.some((k) => keywordInText(k, h)),
    15,
    "Your headline names your target role.",
    i.targetRole.trim() ? `Your headline doesn't mention "${i.targetRole.trim()}". Recruiters search by role.` : "Type the role you want, to check your headline.",
  );
  add(YEARS.test(h), 10, "Your headline shows your experience level.", "Say your experience in the headline, like “5 years” or “Fresher”.");
  add(
    skills.length > 0 && skills.some((s) => keywordInText(s, h)),
    10,
    "Your headline includes one of your key skills.",
    "Put one or two of your strongest skills in the headline.",
  );
  add(sum.length > 0, 10, "You have a profile summary.", "Add a profile summary: your experience, skills and what you want next.");
  const n = words(sum);
  add(n >= 40 && n <= 150, 10, "Your summary is a good length to skim.", n > 150 ? "Your summary is long. Under about 150 words gets read." : "Your summary is short. Aim for about 40 to 150 words.", n > 0 ? 4 : 0);
  add(/\d/.test(sum), 10, "Your summary has a number in it.", "Add one real result with a number: team size, sales, time saved.");
  const covered = roleWords.filter((k) => keywordInText(k, `${h} ${sum}`)).length;
  add(roleWords.length > 0 && covered / roleWords.length >= 0.6, 10, "Your headline and summary use the words for your target role.", "Use more of the words for your target role, where they are true for you.", roleWords.length ? Math.round((covered / roleWords.length) * 10) : 0);
  add(skills.length >= 8, 10, "You list enough key skills.", `You list ${skills.length} skill${skills.length === 1 ? "" : "s"}. Aim for 8 or more that you can back up.`, Math.min(skills.length, 7));

  return { score: Math.min(100, reasons.reduce((a, r) => a + r.points, 0)), reasons };
}

/** From Naukri's own help pages. Nothing here is automated: the person does these on Naukri. */
export const NAUKRI_TIPS = [
  "Add both a resume headline and a profile summary. Naukri shows recruiters both.",
  "Fill in Key skills and IT skills. Recruiters search and shortlist by skill.",
  "Complete the rest of your profile, including your career profile (role, field, preferred location). Naukri says complete profiles get better recommendations and are seen more.",
  "Verify your mobile number and email so recruiters can reach you.",
];
