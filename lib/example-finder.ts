import type { ResumeExample } from "./examples";

/**
 * Ranks example resumes against a few typed words ("bcom fresher meerut",
 * "nurse uk"). Plain word matching on the example's title, roles, stage,
 * category, place, degree and skills. No AI, instant, free.
 */
const STOP = new Set(["a", "an", "and", "for", "the", "in", "of", "to", "my", "i", "am", "resume", "cv", "example", "examples", "sample", "job", "jobs"]);

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9.]+/).map(norm).filter((w) => w.length > 0 && !STOP.has(w));

export function queryTokens(q: string): string[] {
  return q.toLowerCase().split(/[\s,]+/).map(norm).filter((t) => t && !STOP.has(t));
}

type Field = { weight: number; words: string[] };

function fieldsOf(e: ResumeExample): Field[] {
  const r = e.resume;
  return [
    { weight: 4, words: [...words(e.title), norm(e.title)] },
    { weight: 3, words: r.experience.flatMap((x) => [...words(x.role), norm(x.role)]) },
    { weight: 3, words: r.education.flatMap((x) => [...words(x.degree), norm(x.degree)]) },
    { weight: 2, words: words(e.stage) },
    { weight: 2, words: words(e.category) },
    { weight: 2, words: words(r.contact.location ?? "") },
    { weight: 1, words: r.skills.flatMap((s) => words(s)) },
    { weight: 1, words: r.education.flatMap((x) => words(x.school)) },
  ];
}

function tokenMatches(token: string, w: string): boolean {
  if (w === token) return true;
  // The typed word starts a longer one ("nurs" -> nurse), or has a short plural ending ("nurses" -> nurse).
  if (token.length >= 3 && w.startsWith(token)) return true;
  return w.length >= 4 && token.startsWith(w) && token.length - w.length <= 2;
}

/** How many typed words matched, and the weight of the best field each matched in. */
export function scoreExample(e: ResumeExample, tokens: string[]): { matched: number; score: number } {
  const fields = fieldsOf(e);
  let matched = 0;
  let score = 0;
  for (const t of tokens) {
    let best = 0;
    for (const f of fields) if (f.weight > best && f.words.some((w) => tokenMatches(t, w))) best = f.weight;
    if (best > 0) matched++;
    score += best;
  }
  return { matched, score };
}

export type FinderResult = {
  results: { example: ResumeExample; score: number }[];
  /** True when every typed word matched. False means "closest", where only some words did. */
  complete: boolean;
};

/**
 * Examples that match the most typed words, best first. If some match every word, only those show;
 * otherwise the ones matching the most words show, marked incomplete. Null with no usable words
 * (show everything).
 */
export function findExamples(examples: ResumeExample[], query: string): FinderResult | null {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return null;
  const scored = examples.map((example) => ({ example, ...scoreExample(example, tokens) })).filter((x) => x.matched > 0);
  if (scored.length === 0) return { results: [], complete: false };
  const most = Math.max(...scored.map((x) => x.matched));
  const results = scored
    .filter((x) => x.matched === most)
    .sort((a, b) => b.score - a.score)
    .map(({ example, score }) => ({ example, score }));
  return { results, complete: most === tokens.length };
}
