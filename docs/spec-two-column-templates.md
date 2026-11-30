# Four new two-column templates: short spec

Status: built on `dev` (30 Nov 2026), not on `main`. Checked as PDFs at short, normal and long length, with photo and reordered sections. No prices. Brand colours only (accent colour comes from the user's accent setting, default gold). Pro templates, like the other non-free ones.

Why: Enhancv has five two-column designs, Lettr had two (Sidebar, Split). Chosen by Sagar: all four below.

## The four

| Id | Name | Layout | Looks like |
|---|---|---|---|
| `highlights` | The Highlights | Name and contact across the top. Wide left column: summary, experience, projects. Narrow right column with a thin rule: achievements, skills, education, certifications, languages. | Enhancv Elegant |
| `rail` | The Rail | Narrow tinted left rail: contact, skills, education, certifications, languages. Right: name, summary, experience, projects, achievements. | Light, prints well in black and white |
| `portrait` | The Portrait | Full-width accent band with the photo (or initials) and name. Below: light left column (skills, languages, education, certifications), right column experience, summary, projects. | Enhancv Polished |
| `hairline` | The Hairline | Centred name across the top. Below: 60/40 columns split by a thin vertical rule, no tint. Left: summary, experience. Right: skills, education, projects, achievements, certifications, languages. | Plain, printer-friendly |

## Rules every one follows

- Built like the existing templates: a live preview and a PDF, both using the shared section order (`Ordered`/`Sec`), hidden sections, date style, spacing, photo shape, accent colour, company-name accent, "indent bullets" and "section dividers".
- Every section a resume can have appears somewhere. Nothing is dropped when the person turns a section on.
- Photo: drawn when "show photo" is on. The Portrait shows initials in a circle when there is no photo.
- ATS badge: all four are two-column, so they carry "Two-column: check big portals" and appear in the two-column filter and category page. Added to `TWO_COLUMN` in `lib/template-ats.ts`, so the analyst's layout warning applies to them too.
- Text order: main content is written first in the document so simple readers still see experience early.

## Touch points

`lib/templates.ts` (ids), `lib/template-meta.ts` (names, descriptions), `lib/template-ats.ts` (two-column set, style), `components/ResumeEditor.tsx` (preview switch), `components/ResumePdfDocument.tsx` (PDF switch), previews in `components/templates/NewPreviews.tsx`, PDFs in `components/templates/NewPdfs.tsx`. Copy that says "16 templates" becomes 20.

## Not doing

- Word (.docx) layouts for the new ones: Word export keeps its single generic layout for every template, as today.
- New example resumes. A test needs every template used by an example, so four existing examples moved to the new templates: sales-executive (Highlights), registered-nurse-uk-nhs (Rail), receptionist-front-office (Portrait), chartered-accountant (Hairline). The example-page switcher shows every example in all 20.

## Checks

- Render all four at short, normal and long length, with and without photo, with sections reordered and hidden, and look at them.
- Tests: ids registered everywhere (compile-time `Record<TemplateId, ...>` already forces meta and style), two-column set, photo-ready test renders them, every section's text appears in each preview.
