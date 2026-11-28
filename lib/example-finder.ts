import type { ResumeExample } from "./examples";

/**
 * Ranks example resumes against a few typed words ("bcom fresher meerut",
 * "nurse uk"). Plain word matching on the example's title, roles, stage,
 * category, place, degree and skills. No AI, instant, free.
 */
const STOP = new Set(["a", "an", "and", "for", "the", "in", "of", "to", "my", "i", "am", "resume", "cv", "example", "examples", "sample", "job", "jobs"]);

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9.]+/).map(norm).filter((w) => w.length > 0);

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
  // Prefix either way, but only for tokens long enough not to match everything ("nurs" -> nurse).
  return token.length >= 3 && w.length >= 3 && (w.startsWith(token) || token.startsWith(w));
}

/** Score for one example: each typed word counts once, at its best field. 0 means no word matched. */
export function scoreExample(e: ResumeExample, tokens: string[]): number {
  if (tokens.length === 0) return 0;
  const fields = fieldsOf(e);
  let total = 0;
  for (const t of tokens) {
    let best = 0;
    for (const f of fields) if (f.weight > best && f.words.some((w) => tokenMatches(t, w))) best = f.weight;
    total += best;
  }
  return total;
}

/** Examples that match at least one word, best first. With no usable words, returns null (show everything). */
export function findExamples(examples: ResumeExample[], query: string): { example: ResumeExample; score: number }[] | null {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return null;
  return examples
    .map((example) => ({ example, score: scoreExample(example, tokens) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
}
