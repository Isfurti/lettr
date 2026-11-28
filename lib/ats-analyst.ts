import { resumeHasContent } from "@/lib/resume-content";
import { datePairProblem } from "./resume-dates";
import { customSectionText, extraSections, type ResumeData } from "./types";
import { plainResume } from "./rich-text";
import { ACTION_VERBS, isObjectiveStyle } from "./resume-score";
import { MARKETS, marketOf } from "./market";
import { keywordInText, scoreResumeAgainstJob, type AtsResult } from "./ats-score";
import { pageTarget } from "./guidance";
import { projectBullets } from "./resume-sections";
import { monthsWorked } from "./resume-checks";
import { SOFT_LAYOUT, TWO_COLUMN } from "./template-ats";
import { weakVerbAdvice } from "./weak-verbs";
import { findGaps, isCareerBreak, monthLabel } from "./career-break";

/**
 * The ATS score analyst: how well a resume will get through applicant
 * tracking systems (the software companies use to read and rank resumes)
 * and recruiters' first skim. Pure and instant, so it runs in the browser
 * for guests too. Four parts, each with checks that say what to fix:
 *
 * - Readable by job sites: layout, contact details, headings, characters
 * - Keywords for this job: only when a job post is pasted
 * - Content that ranks: numbers, action verbs, bullets, summary, length
 * - Structure and dates: titles, dates, order, education
 *
 * The overall score is a weighted average, then held back by the problems
 * that matter most however good the rest looks: very little content, no
 * numbers in any bullet, or a poor keyword match for the pasted job. A
 * builder resume is always readable and well structured, so those parts
 * weigh less than content and keywords - otherwise a thin, generic resume
 * scores "Good" just for having an email address and dates.
 */

export type CheckStatus = "pass" | "warn" | "fail";

export type AtsCheck = {
  id: string;
  status: CheckStatus;
  label: string;
  detail: string;
  /** Builder section to open to fix it. */
  section?:
    "contact" | "summary" | "experience" | "education" | "skills" | "design";
  /** How much this check counts within its part (default 1). */
  weight?: number;
};

export type AtsCategory = {
  id: "readable" | "keywords" | "content" | "structure";
  label: string;
  score: number;
  weight: number;
  checks: AtsCheck[];
};

export type AtsReport = {
  overall: number;
  verdict: string;
  categories: AtsCategory[];
  keywords: AtsResult | null;
  /** The most valuable fixes first. */
  topFixes: AtsCheck[];
  /** When a serious problem caps the score, what it is (e.g. "very little content"). */
  heldBackBy: string | null;
};

const pts: Record<CheckStatus, number> = { pass: 1, warn: 0.5, fail: 0 };

function category(
  id: AtsCategory["id"],
  label: string,
  weight: number,
  checks: AtsCheck[],
  bonus = 0,
): AtsCategory {
  const total = checks.reduce((n, c) => n + (c.weight ?? 1), 0);
  const score = total
    ? Math.round(
        (checks.reduce((n, c) => n + pts[c.status] * (c.weight ?? 1), 0) /
          total) *
          100,
      )
    : 100;
  return {
    id,
    label,
    weight,
    checks,
    score: Math.max(0, Math.min(100, score + bonus)),
  };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^[+()\d][\d\s()+-]{7,}$/;
const ODD_CHARS = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}★☆✓✔✗➤►■□●◆]/u;
const DATE_LIKE =
  /^(?:[A-Za-z]{3,9}\.?\s+\d{4}|\d{1,2}[/-]\d{4}|\d{4}-\d{1,2}|\d{4}|present|current|now)$/i;

function yearOf(d: string): number | null {
  if (/present|current|now/i.test(d)) return 9999;
  const m = d.match(/(\d{4})/);
  return m ? Number(m[1]) : null;
}

export function analyzeAts(
  input: ResumeData,
  template: string,
  jobPost?: string,
  /** Pages the PDF actually prints to, when measured. Adds the page-length check. */
  pages?: number | null,
): AtsReport {
  const r = plainResume(input);
  const c = r.contact;
  const extra = extraSections(r);
  const bullets = r.experience.flatMap((e) =>
    e.bullets.map((b) => b.trim()).filter(Boolean),
  );
  const allText = [
    r.summary,
    ...bullets,
    ...r.skills,
    ...extra.projects.flatMap((p) => [p.description, p.tech ?? "", ...projectBullets(p)]),
    ...extra.achievements,
    ...customSectionText(r),
  ].join(" ");
  const market = marketOf(input.customization);
  const words =
    allText.split(/\s+/).filter(Boolean).length +
    r.experience.length * 6 +
    r.education.length * 6;

  // ---------- Readable by job sites ----------
  const readable: AtsCheck[] = [];
  readable.push(
    TWO_COLUMN.has(template)
      ? {
          id: "layout",
          status: "warn",
          label: "Two-column layout",
          detail:
            "Some older tracking systems read two columns out of order. For big-company portals, a one-column template is safest.",
          section: "design",
        }
      : SOFT_LAYOUT.has(template)
        ? {
            id: "layout",
            status: "warn",
            label: "Unusual layout or headings",
            detail:
              "This template uses a label column or code-style headings. Most systems cope, but Classic, Modern or Minimal are the safest.",
            section: "design",
          }
        : {
            id: "layout",
            status: "pass",
            label: "One-column layout",
            detail:
              "Tracking systems read this template top to bottom, in the right order.",
          },
  );
  readable.push(
    !c.fullName?.trim()
      ? {
          id: "name",
          status: "fail",
          label: "Name missing",
          detail: "Add your full name at the top.",
          section: "contact",
        }
      : {
          id: "name",
          status: "pass",
          label: "Name at the top",
          detail: "Your name is the first thing systems read.",
        },
  );
  readable.push(
    !c.email?.trim()
      ? {
          id: "email",
          status: "fail",
          label: "No email address",
          detail: "Recruiters can't contact you. Add an email.",
          section: "contact",
        }
      : !EMAIL.test(c.email.trim())
        ? {
            id: "email",
            status: "fail",
            label: "Email looks wrong",
            detail: `"${c.email}" doesn't look like a valid email address.`,
            section: "contact",
          }
        : {
            id: "email",
            status: "pass",
            label: "Email readable",
            detail: "Written as plain text, so systems pick it up.",
          },
  );
  readable.push(
    !c.phone?.trim()
      ? {
          id: "phone",
          status: "warn",
          label: "No phone number",
          detail:
            market === "IN"
              ? "Most Indian recruiters call first. Add a phone number with country code."
              : market === "US"
                ? "US recruiters often call or text to set up a first chat. Add a phone number."
                : "Recruiters and application forms expect a phone number. Add one with the country code.",
          section: "contact",
        }
      : !PHONE.test(c.phone.trim())
        ? {
            id: "phone",
            status: "warn",
            label: "Phone number looks unusual",
            detail: `Write it like ${MARKETS[market ?? "IN"].phoneExample} so systems recognise it.`,
            section: "contact",
          }
        : {
            id: "phone",
            status: "pass",
            label: "Phone readable",
            detail: "Written in a format systems recognise.",
          },
  );
  const hasPhoto = Boolean(input.customization?.showPhoto && input.customization?.photoDataUrl);
  readable.push(
    hasPhoto && (market === "US" || market === "UK")
      ? {
          id: "photo",
          status: "warn",
          label: "Photo on the resume",
          detail: `Employers in ${MARKETS[market].label} expect no photo, and some reject resumes that have one. Systems ignore it anyway.`,
          section: "design",
        }
      : hasPhoto && (market === "IN" || market === "GULF" || market === "EU")
        ? {
            id: "photo",
            status: "pass",
            label: "Photo is acceptable here",
            detail: `A professional photo is acceptable for ${MARKETS[market].label}. It is optional, and systems ignore it.`,
          }
        : hasPhoto
          ? {
              id: "photo",
              status: "warn",
              label: "Photo on the resume",
              detail:
                "Fine for many Indian and Gulf employers, but US, UK and many global companies prefer no photo, and systems ignore it. Pick where you're applying in the Design tab for exact advice.",
              section: "design",
            }
          : {
              id: "photo",
              status: "pass",
              label: "No photo",
              detail: "Nothing for systems to stumble on.",
            },
  );
  if (market === "US" || market === "UK" || market === "EU") {
    const personal =
      Boolean(r.contact.dateOfBirth?.trim() || r.contact.nationality?.trim()) ||
      /\b(date of birth|d\.?o\.?b\.?|marital status|nationality|religion|father'?s name|gender)\b/i.test(
        [allText, r.contact.location ?? "", ...r.languages ?? []].join(" "),
      );
    readable.push(
      personal
        ? {
            id: "personal",
            status: "warn",
            label: "Personal details",
            detail: `Remove date of birth, marital status, nationality or religion. Employers in ${MARKETS[market].label} don't expect them and often can't consider them.`,
            section: "contact",
          }
        : {
            id: "personal",
            status: "pass",
            label: "No personal details",
            detail: `No age, marital status or similar details, which suits ${MARKETS[market].label}.`,
          },
    );
  }
  if (market === "IN") {
    const personalIn =
      Boolean(r.contact.dateOfBirth?.trim()) ||
      /\b(date of birth|d\.?o\.?b\.?|marital status|father'?s name)\b/i.test([allText, r.contact.location ?? ""].join(" "));
    if (personalIn) {
      readable.push({
        id: "personal-in",
        status: "warn",
        weight: 0, // advice only: never lowers the score
        label: "Personal details you can leave off",
        detail: "Date of birth, marital status and father's name aren't needed on an Indian resume. Keep the space for your work, unless a form asks for them.",
        section: "contact",
      });
    }
  }
  if (market === "US" || market === "UK" || market === "IN") {
    if (/\breferences?\s+(?:are\s+)?(?:available\s+)?(?:on|upon)\s+request\b/i.test(allText)) {
      readable.push({
        id: "references",
        status: "warn",
        weight: 0, // advice only: never lowers the score
        label: '"References available on request"',
        detail: "Employers already assume this, and it uses a line you could spend on your work. Remove it.",
        section: "summary",
      });
    }
  }
  readable.push(
    ODD_CHARS.test(allText)
      ? {
          id: "chars",
          status: "warn",
          label: "Emoji or symbols in text",
          detail:
            "Symbols like ★ ✓ ► can turn into garbage when systems read your resume. Use plain words.",
        }
      : {
          id: "chars",
          status: "pass",
          label: "Plain characters",
          detail: "No emoji or symbols that could be misread.",
        },
  );

  // ---------- Keywords ----------
  const keywords =
    jobPost && jobPost.trim().length >= 30
      ? scoreResumeAgainstJob(input, jobPost)
      : null;
  const kwChecks: AtsCheck[] = [];
  if (keywords) {
    const pct = keywords.score;
    kwChecks.push(
      pct >= 70
        ? {
            id: "kw-match",
            status: "pass",
            label: `${pct}% of the job's key terms found`,
            detail:
              "Strong match. Systems that rank by keywords will place you well.",
          }
        : pct >= 45
          ? {
              id: "kw-match",
              status: "warn",
              label: `${pct}% of the job's key terms found`,
              detail: `Add the missing terms that are true for you, e.g. ${keywords.missingKeywords.slice(0, 4).join(", ")}.`,
              section: "skills",
            }
          : {
              id: "kw-match",
              status: "fail",
              label: `Only ${pct}% of the job's key terms found`,
              detail: `Many systems rank this low. Work in the terms that are true for you: ${keywords.missingKeywords.slice(0, 6).join(", ")}.`,
              section: "skills",
            },
    );
    // Keywords inside experience bullets count for more than a skills list.
    const inBullets = keywords.matchedKeywords.filter((k) =>
      bullets.some((b) => keywordInText(k, b)),
    ).length;
    kwChecks.push(
      keywords.matchedKeywords.length === 0
        ? {
            id: "kw-context",
            status: "fail",
            label: "Key terms not used in your experience",
            detail:
              "Show the job's skills in action inside your bullet points.",
            section: "experience",
          }
        : inBullets / keywords.matchedKeywords.length >= 0.4
          ? {
              id: "kw-context",
              status: "pass",
              label: "Key terms used in your experience",
              detail: "You show the skills in action, not just list them.",
            }
          : {
              id: "kw-context",
              status: "warn",
              label: "Key terms mostly in your skills list",
              detail:
                "Recruiters trust skills shown in bullets. Mention a few in what you did and the result.",
              section: "experience",
            },
    );
    const title = r.experience[0]?.role?.toLowerCase() ?? "";
    const jdHead = (jobPost ?? "").toLowerCase().slice(0, 400);
    const titleWords = title.split(/\s+/).filter((w) => w.length > 3);
    kwChecks.push(
      titleWords.length && titleWords.some((w) => jdHead.includes(w))
        ? {
            id: "kw-title",
            status: "pass",
            label: "Job title lines up",
            detail:
              "Your latest title shares words with the job title, which ranking systems weigh heavily.",
          }
        : {
            id: "kw-title",
            status: "warn",
            label: "Job title doesn't match",
            detail:
              "If it's honest, use the job's wording for your role in the summary (e.g. \"Product Marketing Manager with 6 years...\").",
            section: "summary",
          },
    );
  }

  // ---------- Content ----------
  const content: AtsCheck[] = [];
  const quantified = bullets.filter((b) => /\d/.test(b)).length;
  const actionLed = bullets.filter((b) =>
    ACTION_VERBS.includes(
      b
        .split(/\s+/)[0]
        ?.toLowerCase()
        .replace(/[^a-z]/g, "") ?? "",
    ),
  ).length;
  // Advice only: a plain opener is not an error, so it never lowers the score.
  const weak = weakVerbAdvice(bullets);
  if (weak) content.push({ id: "weak-verbs", status: "warn", ...weak, section: "experience", weight: 0 });
  if (bullets.length === 0) {
    content.push({
      id: "bullets",
      status: "fail",
      label: "No experience bullets",
      detail: "Add 2-6 bullets per role: what you did and the result.",
      section: "experience",
      weight: 3,
    });
  } else {
    content.push(
      quantified / bullets.length >= 0.5
        ? {
            id: "numbers",
            status: "pass",
            label: `${quantified} of ${bullets.length} bullets have numbers`,
            detail: "Numbers prove impact and stand out on a quick read.",
            weight: 3,
          }
        : {
            id: "numbers",
            status: quantified / bullets.length >= 0.25 ? "warn" : "fail",
            label: `Only ${quantified} of ${bullets.length} bullets have numbers`,
            detail:
              "Add a number where you can: %, ₹, time saved, team size, customers, rankings.",
            section: "experience",
            weight: 3,
          },
    );
    content.push(
      actionLed / bullets.length >= 0.6
        ? {
            id: "verbs",
            status: "pass",
            label: "Bullets start with strong verbs",
            detail: "Led, Built, Grew... reads as ownership.",
            weight: 2,
          }
        : {
            id: "verbs",
            status: "warn",
            label: `${bullets.length - actionLed} bullets don't start with an action verb`,
            detail:
              "Start with what you did: Led, Built, Reduced, Launched, Negotiated.",
            section: "experience",
            weight: 2,
          },
    );
    const long = bullets.filter((b) => b.split(/\s+/).length > 35).length;
    content.push(
      long === 0
        ? {
            id: "length-b",
            status: "pass",
            label: "Bullets are easy to skim",
            detail: "Each one fits in a line or two.",
          }
        : {
            id: "length-b",
            status: "warn",
            label: `${long} bullet${long === 1 ? " is" : "s are"} very long`,
            detail: "Keep bullets under about 30 words so they get read.",
            section: "experience",
          },
    );
  }
  // AI rewrites leave [X]-style blanks for real numbers; they must be filled in before applying.
  const BLANK = /\[[^\]]{1,30}\]/;
  const withBlanks = [r.summary, ...bullets].filter((t) => BLANK.test(t)).length;
  if (withBlanks)
    content.push({
      id: "blanks",
      status: "fail",
      label: `${withBlanks} line${withBlanks === 1 ? " has" : "s have"} blanks to fill in`,
      detail:
        "Replace the [X]-style blanks with your real numbers, or delete them before you apply.",
      section: BLANK.test(r.summary) ? "summary" : "experience",
      weight: 2,
    });
  const sw = r.summary.trim().split(/\s+/).filter(Boolean).length;
  content.push(
    sw === 0
      ? {
          id: "summary",
          status: "warn",
          label: "No summary",
          detail:
            "A 2-3 line summary with your title and strengths helps ranking and the 6-second skim.",
          section: "summary",
        }
      : sw > 90
        ? {
            id: "summary",
            status: "warn",
            label: "Summary is long",
            detail: "Trim it to 2-3 sentences.",
            section: "summary",
          }
        : isObjectiveStyle(r.summary)
          ? {
              id: "summary",
              status: "warn",
              label: "Summary reads like an objective",
              detail:
                "Say what you do and what you're great at, not what you're looking for. Lead with your title.",
              section: "summary",
            }
          : {
            id: "summary",
            status: "pass",
            label: "Summary present",
            detail:
              "Gives systems and recruiters your title and focus up front.",
          },
  );
  content.push(
    r.skills.length === 0
      ? {
          id: "skills",
          status: "fail",
          label: "No skills listed",
          detail:
            "Many systems search a skills section directly. Add 6-15 real skills.",
          section: "skills",
        }
      : r.skills.length < 5
        ? {
            id: "skills",
            status: "warn",
            label: `Only ${r.skills.length} skills listed`,
            detail:
              "Aim for 6-15 skills, matching the job's wording where honest.",
            section: "skills",
          }
        : r.skills.length > 25
          ? {
              id: "skills",
              status: "warn",
              label: `${r.skills.length} skills is a lot`,
              detail: "Keep the 10-20 that matter most for this job.",
              section: "skills",
            }
          : {
              id: "skills",
              status: "pass",
              label: `${r.skills.length} skills listed`,
              detail: "A good, searchable skills section.",
            },
  );
  content.push(
    words < 150
      ? {
          id: "length",
          status: "fail",
          label: "Very little content",
          detail:
            "Under about 150 words gives systems too little to match. Add roles, bullets and skills.",
          section: "experience",
          weight: 2,
        }
      : words > 1100
        ? {
            id: "length",
            status: "warn",
            label: "Long resume",
            detail:
              "Over about 1,100 words. Unless you're senior, aim for one page (Design → Fit to one page).",
            section: "design",
            weight: 2,
          }
        : {
            id: "length",
            status: "pass",
            label: "Good length",
            detail: "Enough to match on, short enough to read.",
            weight: 2,
          },
  );

  // ---------- Structure ----------
  const structure: AtsCheck[] = [];
  const titled = r.experience.filter(
    (e) => e.role.trim() && (e.company.trim() || isCareerBreak(e)),
  ).length;
  structure.push(
    r.experience.length === 0
      ? {
          id: "roles",
          status: "warn",
          label: "No work experience",
          detail:
            "Add internships, freelance or part-time work. For freshers, projects count too.",
          section: "experience",
        }
      : titled === r.experience.length
        ? {
            id: "roles",
            status: "pass",
            label: "Every role has a title and company",
            detail: "Systems file each job correctly.",
          }
        : {
            id: "roles",
            status: "fail",
            label: "A role is missing its title or company",
            detail: "Fill in both so systems can file the job.",
            section: "experience",
          },
  );
  // A gap of six months or more with nothing explaining it. Advice only: a gap is normal, silence about it is what recruiters notice.
  const gaps = findGaps(r, new Date());
  if (gaps && gaps.length > 0) {
    const g = gaps[0];
    structure.push({
      id: "gap",
      status: "warn",
      label: `A gap of about ${g.months} months (${monthLabel(g.from)} to ${monthLabel(g.to)})`,
      detail: 'Recruiters notice unexplained gaps. Add a "Career break" entry with the reason and anything you did: a course, freelance work, caring for family.',
      section: "experience",
      weight: 0,
    });
  }
  const dates = r.experience
    .flatMap((e) => [e.startDate, e.endDate])
    .concat(r.education.flatMap((e) => [e.startDate, e.endDate]));
  const filled = dates.filter((d) => d?.trim());
  const odd = filled.filter((d) => !DATE_LIKE.test(d.trim()));
  // An end before its start, or a job that hasn't started yet, makes
  // systems miscount your experience (and looks careless to a recruiter).
  const badRole = r.experience.find((e) => datePairProblem(e.startDate, e.endDate));
  const badSchool = r.education.find((e) => datePairProblem(e.startDate, e.endDate, { endMayBeFuture: true }));
  const wrongDates = badRole
    ? `${badRole.role || "A role"}: ${datePairProblem(badRole.startDate, badRole.endDate)}`
    : badSchool
      ? `${badSchool.school || "Your education"}: ${datePairProblem(badSchool.startDate, badSchool.endDate, { endMayBeFuture: true })}`
      : null;
  const wrongDatesSection = badRole ? "experience" : "education";
  // Page length against what employers in the chosen market expect.
  if (typeof pages === "number" && pages > 0) {
    const target = pageTarget(market, input);
    const where = market ? MARKETS[market].label : "most countries";
    const pageWord = (n: number) => `${n} page${n === 1 ? "" : "s"}`;
    structure.push(
      pages <= target
        ? {
            id: "pages",
            status: "pass",
            label: `${pageWord(pages)}, right for ${where}`,
            detail: `Employers in ${where} expect up to ${pageWord(target)} for your experience.`,
          }
        : {
            id: "pages",
            status: pages - target >= 2 ? "fail" : "warn",
            label: `${pageWord(pages)}: longer than ${where} expects`,
            detail: `Aim for ${pageWord(target)}. Trim older bullets, or use "Fit to one page" in Design.`,
            section: "design",
            weight: 2,
          },
    );
  }
  structure.push(
    r.experience.length === 0
      ? {
          id: "dates",
          status: "fail",
          label: "No work dates",
          detail:
            "Add your roles with start and end dates so systems can work out your experience.",
          section: "experience",
        }
      : r.experience.some((e) => !e.startDate.trim())
        ? {
            id: "dates",
            status: "fail",
            label: "Missing dates",
            detail:
              "Add a start date (month and year) to every role. Systems use them to work out your experience.",
            section: "experience",
          }
        : wrongDates
          ? {
              id: "dates",
              status: "fail",
              label: "Dates that don't add up",
              detail: wrongDates,
              section: wrongDatesSection,
            }
        : odd.length
          ? {
              id: "dates",
              status: "warn",
              label: "Some dates are hard to read",
              detail: `Use "Jan 2024" style dates instead of "${odd[0]}".`,
              section: "experience",
            }
          : {
              id: "dates",
              status: "pass",
              label: "Dates are clear",
              detail: "Systems can calculate your years of experience.",
            },
  );
  // A career break can sit anywhere the person likes; only real jobs have to run newest first.
  const jobsOnly = r.experience.filter((e) => !isCareerBreak(e));
  const starts = jobsOnly.map(
    (e) => yearOf(e.endDate) ?? yearOf(e.startDate),
  );
  const ordered = starts.every(
    (y, i) =>
      i === 0 ||
      y === null ||
      starts[i - 1] === null ||
      (starts[i - 1] as number) >= (y as number),
  );
  if (jobsOnly.length > 1)
    structure.push(
      ordered
        ? {
            id: "order",
            status: "pass",
            label: "Newest job first",
            detail: "The order recruiters and systems expect.",
          }
        : {
            id: "order",
            status: "warn",
            label: "Jobs aren't newest first",
            detail: "List your most recent role at the top.",
            section: "experience",
          },
    );
  structure.push(
    r.education.length
      ? {
          id: "education",
          status: "pass",
          label: "Education included",
          detail: "Many filters check for a degree.",
        }
      : {
          id: "education",
          status: "warn",
          label: "No education",
          detail: "Add your highest qualification. Many portals filter on it.",
          section: "education",
        },
  );
  if (market === "IN" && r.education.length > 1) {
    const SCHOOL_LEVEL = /\b(10th|12th|class\s*(?:x|xii|10|12)|ssc|hsc|cbse|icse|isc|matriculation|higher secondary|secondary school)\b/i;
    const school = r.education.filter((e) => SCHOOL_LEVEL.test(`${e.degree} ${e.school}`));
    // Only when there is something above school level, and about five years of dated work.
    if (school.length > 0 && school.length < r.education.length && (monthsWorked(r, new Date()) ?? 0) >= 60) {
      structure.push({
        id: "school-marks",
        status: "warn",
        weight: 0, // advice only: never lowers the score
        label: "Class 10 and 12 listed",
        detail: "With five or more years of work, recruiters look at your degree and jobs. Remove school marks to save space.",
        section: "education",
      });
    }
  }

  // The keyword part is mostly the match itself; showing skills in bullets
  // and a matching title only nudge it. (A 13% match must never read as fine.)
  const keywordCategory = (): AtsCategory => {
    const support = category("keywords", "", 0, kwChecks.filter((c) => c.id !== "kw-match")).score;
    return {
      ...category("keywords", "Keywords for this job", 40, kwChecks),
      score: Math.round(0.7 * (keywords?.score ?? 0) + 0.3 * support),
    };
  };

  // Content and keywords decide whether a resume gets picked. A builder
  // resume is nearly always readable and well structured, so those weigh less.
  const categories = [
    category("readable", "Readable by job sites", keywords ? 10 : 20, readable),
    ...(keywords ? [keywordCategory()] : []),
    category("content", "Content that ranks", keywords ? 35 : 55, content),
    category("structure", "Structure and dates", keywords ? 15 : 25, structure),
  ];
  const totalWeight = categories.reduce((n, cat) => n + cat.weight, 0);
  const average = Math.round(
    categories.reduce((n, cat) => n + cat.score * cat.weight, 0) / totalWeight,
  );

  // Serious problems hold the score back however good the rest looks.
  const caps: { max: number; reason: string }[] = [];
  if (bullets.length === 0) caps.push({ max: 40, reason: "no experience bullets" });
  if (words < 80) caps.push({ max: 49, reason: "very little content" });
  else if (words < 150) caps.push({ max: 75, reason: "not much content yet" });
  if (bullets.length > 0 && quantified / bullets.length < 0.25)
    caps.push({ max: 79, reason: "few numbers in your bullets" });
  if (keywords) {
    const pct = keywords.score;
    const reason = `a ${pct}% keyword match`;
    if (pct < 30) caps.push({ max: 49, reason });
    else if (pct < 50) caps.push({ max: 64, reason });
    else if (pct < 70) caps.push({ max: 84, reason });
  }
  const binding = caps
    .filter((c) => c.max < average)
    .sort((a, b) => a.max - b.max);
  const overall = binding.length ? binding[0].max : average;
  const heldBackBy = binding.length
    ? binding
        .filter((c) => c.max === binding[0].max)
        .slice(0, 2)
        .map((c) => c.reason)
        .join(" and ")
    : null;

  const order: Record<CheckStatus, number> = { fail: 0, warn: 1, pass: 2 };
  const weightOf = (ch: AtsCheck) =>
    (categories.find((cat) => cat.checks.some((c) => c.id === ch.id))?.weight ??
      0) * (ch.weight ?? 1);
  const topFixes = categories
    .flatMap((cat) => cat.checks)
    .filter((ch) => ch.status !== "pass")
    .sort(
      (a, b) =>
        order[a.status] - order[b.status] || weightOf(b) - weightOf(a),
    )
    .slice(0, 5);

  const verdict =
    overall >= 85
      ? "Excellent. This resume will read cleanly and rank well."
      : overall >= 70
        ? "Good. A few fixes will help it rank higher."
        : overall >= 50
          ? "Fair. Fix the items below before applying to big-company portals."
          : "Needs work. Systems may skip or misread this resume.";

  // Nothing written yet: layout checks pass on an empty page, so don't hand out points for them.
  if (!resumeHasContent(input)) {
    return {
      overall: 0,
      verdict: "Add your details to see your score.",
      categories: categories.map((cat) => ({ ...cat, score: 0 })),
      keywords,
      topFixes,
      heldBackBy: null,
    };
  }

  return {
    overall,
    verdict,
    categories,
    keywords,
    topFixes,
    heldBackBy,
  };
}
