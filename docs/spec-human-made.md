# "Human-made" resumes: short spec

Status: Part A and Part B built on `dev` (30 Nov 2026). Not on `main`. Not built: Word (.docx) export changes, gallery accent swatches, Part C content. Spacing pass: all 16 templates rendered at short, normal and long length, no layout problems found, so no spacing changes were made. For `dev`. No prices anywhere. Brand colours only (navy, gold, blue, cream).

Goal: a resume made with Lettr should read and look like a careful person made it, not a tool. This also gives us honest marketing material.

Rule that does not change: **human never means invented.** `lib/ai-honesty.ts` stays in force. We make the writing plainer and more specific by asking the person for real detail, not by letting the AI add colour.

## Part A. The words

1. **Ask for one real detail before rewriting.** In the bullet polish box, one optional prompt under the rough point: "What changed because of it? A number, a time saved, a person who noticed." The answer is added to the facts the AI may use. Skipped = today's behaviour with `[X]` blanks.
2. **Stock-phrase filter (code, no AI cost).** New `lib/stock-phrases.ts`: a list of phrases that make a resume sound machine-written ("spearheaded", "leveraged", "results-driven", "dynamic", "cross-functional initiatives", "drive stakeholder alignment", "proven track record", "passionate about"). Used in one place only: AI options containing one are dropped or re-asked once, same pattern as `guardRewrites`. Decided 30 Nov: **no advice or warning about these phrases is shown anywhere** (not in the free checker, not in the builder, not in the ATS analyst). Users never see this check; they just get plainer options.
3. **Variety in the prompt.** The three options must open with different verbs and differ in length. No two bullets in one role may open with the same word (rule-based check already exists for repeated "managed"/"handled"; extend to any repeat).
4. **Summary.** Same checks apply to the AI summary options (`generateSummary`): no stock phrases, one concrete fact from the person's own history.
5. **Not doing:** a "humaniser" that rewrites text to dodge AI detectors. It would be dishonest marketing and unreliable.

## Part B. The design

All of this uses the existing accent colour setting (`accentColor`). Nothing new for the user to configure.

1. **Skills as chips** on the modern templates, in editor preview and PDF. The text stays real text (selectable, readable by ATS). One-column ATS-safe templates keep a plain comma list unless the person turns chips on. Open question below.
2. **Accent on company names and dates** in the templates that currently use black for everything.
3. **Spacing pass:** consistent gaps between roles and sections, so no template looks crowded or stretched when content is short. Check each of the 16 templates with a short, a normal and a long resume.
4. **Gallery:** show each template with the person's own accent colour (or a swatch row) so the colour choice is visible before they commit. A fixed "colour filter" is not honest here, because the accent is the user's choice.
5. **Not doing:** hand-drawn or decorative elements, photos by default, or anything that breaks one-column parsing.

## Part C. Marketing (no build)

- Before/after bullet pairs from Part A, using the made-up sample person only. Works as a reel and a homepage strip.
- Label clearly: "Sample resume. Person and numbers are made up." Same rule as `/examples`.
- Claim only what we do: "plain wording, no stock phrases". Do not claim "undetectable by AI detectors" or "recruiters can't tell".

## Order of work

1. Part A items 2 and 3 (pure code, tested, no cost). The ATS analyst is not touched.
2. Part A item 1 (small UI change in the bullet box).
3. Part B items 3, 2, 1, in that order.
4. Part B item 4, then the Part C content.

## Tests

Stock-phrase detection, repeated-opener check, honesty guard still passes on every new option, analyst output unchanged. Visual check of each template at three content lengths.

## Open questions

- Chips: on by default for modern templates, or an on/off switch?
