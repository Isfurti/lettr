/**
 * Weak opening verbs and truer, stronger ones, taken from the synonym guides in lib/guides.ts.
 * The "duty" openers (responsible for, worked on, helped...) are already flagged by the duty check in
 * lib/resume-checks.ts, so they are not repeated here. Pure and rule-based: no AI, no cost.
 *
 * Every suggestion comes with its meaning ("Led: a team you guided"), because a stronger verb that is
 * not true is worse than a plain one.
 */

type Alt = { verb: string; when: string };

/** Openers that say little. `always` ones are flagged on a single bullet; the rest only when repeated. */
const WEAK: { opener: string; always: boolean; alts: Alt[] }[] = [
  {
    opener: "managed",
    always: false,
    alts: [
      { verb: "Led", when: "a team you guided day to day" },
      { verb: "Coordinated", when: "people, schedules or vendors you kept on track" },
      { verb: "Supervised", when: "staff or workers you directly supervised" },
      { verb: "Oversaw", when: "a process or area you were accountable for" },
    ],
  },
  {
    opener: "handled",
    always: false,
    alts: [
      { verb: "Owned", when: "work you were fully accountable for" },
      { verb: "Processed", when: "invoices, claims or orders" },
      { verb: "Resolved", when: "problems and customer issues" },
      { verb: "Maintained", when: "systems, records or accounts" },
    ],
  },
  {
    opener: "did",
    always: true,
    alts: [
      { verb: "Completed", when: "a task or project you finished" },
      { verb: "Delivered", when: "a finished output" },
      { verb: "Prepared", when: "reports, documents or analyses" },
    ],
  },
  {
    opener: "made",
    always: true,
    alts: [
      { verb: "Built", when: "something new you created" },
      { verb: "Produced", when: "reports, content or goods" },
      { verb: "Prepared", when: "documents or analyses" },
    ],
  },
  {
    opener: "used",
    always: true,
    alts: [
      { verb: "Analysed", when: "data with a tool" },
      { verb: "Built", when: "something with a tool" },
      { verb: "Automated", when: "a manual task you scripted" },
    ],
  },
  {
    opener: "participated",
    always: true,
    alts: [
      { verb: "Contributed", when: "a clear part of a bigger result" },
      { verb: "Collaborated", when: "work done with others as equals" },
      { verb: "Presented", when: "something you showed to others" },
    ],
  },
  {
    opener: "got",
    always: true,
    alts: [
      { verb: "Won", when: "an award, deal or contract" },
      { verb: "Earned", when: "a certification or result" },
      { verb: "Secured", when: "an approval or a client" },
    ],
  },
];

export type WeakVerbFinding = { opener: string; count: number; alts: Alt[] };

/** The first word of a bullet, lower-cased and stripped of punctuation. */
function firstWord(b: string): string {
  return b.trim().split(/\s+/)[0]?.toLowerCase().replace(/[^a-z]/g, "") ?? "";
}

/** Weak openers in a set of bullets, most used first. A repeated "managed" is flagged; a lone one is not. */
export function findWeakVerbs(bullets: string[]): WeakVerbFinding[] {
  const counts = new Map<string, number>();
  for (const b of bullets) {
    const w = firstWord(b);
    if (w) counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  return WEAK.flatMap((w) => {
    const count = counts.get(w.opener) ?? 0;
    return count >= (w.always ? 1 : 2) ? [{ opener: w.opener, count, alts: w.alts }] : [];
  }).sort((a, b) => b.count - a.count);
}

/** A plain sentence for the ATS panel, with a few truer options. Null when there is nothing to say. */
export function weakVerbAdvice(bullets: string[]): { label: string; detail: string } | null {
  const found = findWeakVerbs(bullets);
  if (found.length === 0) return null;
  const top = found[0];
  const cap = top.opener[0].toUpperCase() + top.opener.slice(1);
  const opts = top.alts
    .slice(0, 3)
    .map((a) => `${a.verb} (${a.when})`)
    .join(", ");
  return {
    label: `“${cap}” opens ${top.count === 1 ? "a bullet" : `${top.count} bullets`}`,
    detail: `It says little about what you did. If it's true, try: ${opts}. Keep the plain word if none of these fits, since every word must be true.`,
  };
}
