# Template reach: short spec

Status: built on `dev` (30 Nov 2026), not on `main`. Change from this spec: 15 of 16 templates draw a photo (only Scholar does not), so there is a "Photo-ready" filter and a "No photo slot" note on Scholar, not a tag on every card. Category pages hide the filter row. For `dev`. No prices. Brand colours only.

Source: comparison with Enhancv's template pages (30 Nov 2026). Enhancv's reach comes from many pages built on about 20 base designs, not from more designs. Lettr already has a page per role (53 examples at `/examples/[slug]`, each with "why this works", guides, related examples, in the sitemap). So we do not add role pages. We add what is missing around them.

## 1. Photo-ready badge and filter (small)

- Gallery card: a small "Photo" tag on templates that draw the photo. Filter chip "Photo-ready" beside Layout and Style.
- Only templates that actually render the photo get the tag. Checked in code at build time, covered by a test that fails if a template is tagged but has no photo code.
- No change to how photos work, and no claim that a photo helps. (US/UK pages already say leave it out.)

## 2. "See this example in another template" (medium)

- On each `/examples/[slug]` page: a row of template choices under the resume image. Picking one re-draws the same made-up resume in that template, in place. Client state only, no new pages.
- Offers ATS-safe one-column templates first; each choice shows its ATS badge.
- "Use this example" opens the builder with the chosen template.
- Why: one example becomes 16 looks, which is what Enhancv's "role x template" pages do, without 800 new URLs.

## 3. Template category pages (medium, SEO)

- New pages: `/templates/ats-friendly`, `/templates/one-column`, `/templates/two-column`, `/templates/traditional`, `/templates/modern`, `/templates/creative`, `/templates/free`.
- Each uses the existing filter data (`atsLevel`, `STYLE_OF`, `isTemplateFree`), so the lists cannot disagree with the gallery. Each has its own title, a short honest intro, and the matching cards.
- Intros say what we check ("one column, read top to bottom"), never "ATS-tested" and never "beats ATS".
- Added to the sitemap. A category with fewer than 2 templates is not published.

## Not doing

- Company logos on roles (needs logo sources, adds clutter, no ATS value).
- A three-column template (poor ATS reading).
- New role pages (they exist).

## Order

1 (smallest), then 2, then 3.

## Tests

Photo tag matches code; category lists equal the gallery filter results; switcher keeps the resume data unchanged; sitemap includes only categories with 2 or more templates.
