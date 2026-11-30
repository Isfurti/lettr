/**
 * Phrases that make a resume sound machine-written. Used only to filter AI options quietly
 * (lib/ai-honesty.ts): nothing about them is ever shown to the user. Pure code, no AI, no cost.
 *
 * If the person wrote the phrase themselves, it stays: "leveraged buyout" and "dynamic pricing" are real.
 * The list is short on purpose. A long list drops good options.
 */

const STOCK: RegExp[] = [
  /\bspearhead(s|ed|ing)?\b/i,
  /\bleverag(e|es|ed|ing)\b/i,
  /\bsynerg(y|ies|ize|ise|ized|ised)\b/i,
  /\bresults?[- ](driven|oriented)\b/i,
  /\bdetail[- ]oriented\b/i,
  /\bdynamic (professional|individual|team|environment)\b/i,
  /\b(team player|go[- ]getter|self[- ]starter|thought leader|value[- ]add)\b/i,
  /\bproven track record\b/i,
  /\bpassionate (about|professional|individual)\b/i,
  /\bcross[- ]functional initiatives\b/i,
  /\b(drive|driving|drove) (stakeholder alignment|operational excellence|strategic initiatives)\b/i,
  /\bfast[- ]paced environment\b/i,
  /\bthink(ing)? outside the box\b/i,
  /\bhit the ground running\b/i,
  /\bcultivat(e|es|ed|ing)\b/i,
];

/** The stock phrase an option uses, or null. A phrase the person wrote in their own source text is allowed. */
export function stockPhrase(option: string, source: string): string | null {
  for (const re of STOCK) {
    const m = option.match(re);
    if (m && !re.test(source)) return m[0];
  }
  return null;
}

const firstWord = (s: string) => (s.trim().toLowerCase().match(/[a-z]+/) ?? [""])[0];

/**
 * Up to `max` options, preferring different opening words, so three bullets don't all start "Led".
 * Keeps the original order among the picks. If there are too few distinct openers, repeats fill the gap:
 * a repeated opener is better than fewer options.
 */
export function pickVaried(options: string[], max = 3): string[] {
  const picked: string[] = [];
  const seen = new Set<string>();
  for (const o of options) {
    const w = firstWord(o);
    if (picked.length < max && !seen.has(w)) {
      picked.push(o);
      seen.add(w);
    }
  }
  for (const o of options) {
    if (picked.length >= max) break;
    if (!picked.includes(o)) picked.push(o);
  }
  return options.filter((o) => picked.includes(o));
}
