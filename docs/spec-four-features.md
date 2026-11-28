# Four features: short spec

Status: built on `dev`, not on `main`. Last updated 28 Nov 2026. No prices anywhere.

## 1. Proof line on the homepage

- What: one line under the hero buttons with real figures from our own database.
- Data: resumes created (`resumes` table) and review rating and count (`getReviewStats`).
- Honesty rule: a figure shows only when it is at least its threshold (`lib/proof.ts`: 100 resumes, 5 reviews). Below that, nothing renders, so no line is better than a thin or invented one.
- Numbers are rounded down ("500+"), never up. Rating shows one decimal, only from real reviews.
- Revalidates hourly with the rest of the homepage.

## 2. "Help me pick a template"

- What: a three-question picker on /templates (career stage, field, what matters most).
- Output: two suggested templates from the 16 we have, with the reason, a "Use this template" button, and a link to jump to it in the grid.
- No AI, no cost, no account. Rules live in `lib/template-picker.ts` and are tested.
- Free vs Pro is shown on each suggestion, same as the grid.

## 3. Country rules in the score

Already in the product: photo (US, UK), personal details (US, UK, EU), page length per market, spelling (US, UK). Added now, in the ATS analyst:

- India: date of birth, marital status, father's name are not needed. Advice only.
- India, experienced (about 5+ years of dated work): Class 10 and 12 entries can go.
- US, UK, India: "references available on request" can go.
- All three are advice (warn), shown only when the person chose that market, and they use the same wording style as the existing checks.

## 4. Example finder

- What: a "Find an example" box on /examples. Type "BCom fresher Meerut" or "nurse UK".
- It ranks the existing examples by matching words in title, role, category, stage, location and skills. Instant, free, no AI.
- Shows the best matches first, each labelled as a made-up person. If nothing matches well it says so and offers the blank builder.
- Not built: an AI "write me a sample" generator. It would cost per use, needs caps and the honesty rules in `lib/ai-honesty.ts`. Needs your decision first.
