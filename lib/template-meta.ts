import type { TemplateId } from "./templates";

/** Names, one-line descriptions and tags for the 20 templates, shared by the gallery, category pages and example pages. */
// Typed as Record<TemplateId, ...> rather than a plain array - if a new
// template is ever added to TEMPLATE_IDS without adding its metadata here
// (or vice versa), this is a compile error, not a silent runtime gap. This
// is exactly the class of bug that let the admin templates page drift 6
// templates out of date before.
export const TEMPLATE_META: Record<TemplateId, { name: string; description: string; tags: string[] }> = {
  classic: { name: "The Classic", description: "Understated serif headings with hairline rules. ATS-friendly and easy to scan.", tags: ["ATS-friendly", "Traditional"] },
  modern: { name: "The Modern", description: "A dark header band and left-accent section titles, with rounded skill chips.", tags: ["Visual", "Tech"] },
  compact: { name: "The Compact", description: "Same clean structure as Classic, tightened up to fit more onto one page.", tags: ["Dense", "Experienced"] },
  bold: { name: "The Bold", description: "Large uppercase name, heavy section blocks. Built to stand out at a glance.", tags: ["High-impact", "Leadership"] },
  sidebar: { name: "The Sidebar", description: "Two-column layout with a colored contact/skills rail down the side.", tags: ["Two-column", "Design-forward"] },
  minimal: { name: "The Minimal", description: "Zero color, pure typographic hierarchy. Built for maximum ATS-parser safety.", tags: ["ATS-friendly", "Understated"] },
  executive: { name: "The Executive", description: "Centered layout, generous whitespace, a refined serif name.", tags: ["Premium", "Senior roles"] },
  technical: { name: "The Technical", description: "Monospace accents and a code-inspired structure, built for engineers.", tags: ["Tech", "Engineering"] },
  timeline: { name: "The Timeline", description: "A connecting line down the left visually links each role in sequence.", tags: ["Visual", "Career growth"] },
  elegant: { name: "The Elegant", description: "Thin hairline dividers and italic role titles for an editorial feel.", tags: ["Editorial", "Understated"] },
  ribbon: { name: "The Ribbon", description: "A bold accent ribbon beside your name and pill-shaped section labels.", tags: ["Visual", "Friendly"] },
  split: { name: "The Split", description: "Your story on the left; contact, skills and education in a tinted column on the right.", tags: ["Two-column", "Tidy"] },
  scholar: { name: "The Scholar", description: "Centred and calm, with education first. Made for academic and research roles.", tags: ["Academic", "Traditional"] },
  fresher: { name: "The Fresher", description: "Education, projects and skills come first, so students and freshers lead with their strengths.", tags: ["Students", "Campus placements"] },
  grid: { name: "The Grid", description: "Section names in a neat left column with your content beside them. Clean and structured.", tags: ["Structured", "Modern"] },
  highlights: { name: "The Highlights", description: "Name across the top, your story on the left, achievements and skills in a narrow ruled column.", tags: ["Two-column", "Achievements"] },
  rail: { name: "The Rail", description: "A light tinted rail for contact, skills and education; your name and story fill the page beside it.", tags: ["Two-column", "Prints well"] },
  portrait: { name: "The Portrait", description: "A colour band with your photo or initials, then details on the left and your story on the right.", tags: ["Two-column", "Photo"] },
  hairline: { name: "The Hairline", description: "A centred name and two plain columns split by one thin line. No tint, easy on the printer.", tags: ["Two-column", "Plain"] },
  spotlight: { name: "The Spotlight", description: "A tinted header card with your initials and your summary called out up top.", tags: ["Visual", "Personal brand"] },
};

