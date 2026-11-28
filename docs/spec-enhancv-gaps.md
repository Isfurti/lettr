# Enhancv gaps: short spec

Status: building on `dev`, not on `main`. 28 Nov 2026. No prices anywhere. Brand colours only (navy, gold, blue, cream).

Of the six Enhancv strengths, two already exist and are left alone: the homepage promise ("Make your resume impossible to skip") and the Services menu that links the whole toolkit. Three are built here; the sixth (their look) does not apply.

## 1. Template filters and an honest ATS badge

- Filters above the grid: Layout (all, one column, two column), Style (all, traditional, modern, creative), Free only. Pure client state, no new data.
- Each card shows an ATS badge taken from the same rule the ATS analyst uses, so the card and the score never disagree:
  - one column → "ATS-safe"
  - `grid`, `technical` → "Mostly ATS-safe" (label column or code-style headings)
  - `sidebar`, `split` → "Two-column: check big portals"
- The two sets move to `lib/template-ats.ts`; `lib/ats-analyst.ts` imports them. One source of truth.
- Not claimed: "ATS-tested". We have not tested against real systems; the badge says what our analyst checks.

## 2. Privacy line near uploads

- One line next to every upload box (resume import, resume checker, LinkedIn PDF): we never sell the file or share it with employers, and our AI provider does not train on it.
- Wording matches `/privacy` exactly in meaning. Lives in `components/PrivacyNote.tsx` as `UPLOAD_NOTE`, so the privacy page and the notes cannot drift apart without a change in one file.
- Not claimed: "never shared with third parties". That is untrue: the text goes to our AI provider to do the job.

## 3. AI "Generate an example"

- What: a box on /examples. Type "Business Analyst, 12 years, healthcare, Denver", get a complete made-up resume, shown in a fitting template.
- Honest by label: every result says "Sample only. The person, employers and numbers are made up." Same rule as the 53 hand-written examples. Nothing is saved to anyone's account.
- Model: the cheaper fast model, one call, about 1,000 tokens out. No personal data is sent: only the typed brief.
- Cost control:
  - signed in: daily cap per plan through the existing fair-use system (free 2, older free 3, Pro 10), inside the all-AI daily total;
  - not signed in: 1 per visitor per day (hashed address), and a site-wide ceiling of 500 a day, same pattern as the guest rewrite;
  - a failed call refunds the try; input is capped at 200 characters.
- Safety: the brief is checked (must read like a job: 3 to 200 characters); the output is parsed and cleaned by the same function the import uses; the person's name is invented, the email and phone are placeholders; anything that fails to parse shows a plain error, never half a resume.
- The result offers "Build my own in this template", never "use this resume": the person is made up.
- Not built: saving the sample, editing it in place, PDF download of it.

## Tests

Pure functions are tested: the ATS level per template, the filters, the brief check, the generator's cleaning step, the cap table.
