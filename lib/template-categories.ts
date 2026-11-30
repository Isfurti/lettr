import { TEMPLATE_IDS, isTemplateFree, type TemplateId } from "./templates";
import { STYLE_OF, TWO_COLUMN, atsLevel } from "./template-ats";

/**
 * Category pages under /templates/<slug>. Each category is a rule over the same data the gallery filters
 * use (atsLevel, STYLE_OF, isTemplateFree), so a category page and the gallery can never disagree.
 * Intros say what Lettr checks. They never say "ATS-tested": we have not tested against real systems.
 */
export type TemplateCategory = {
  slug: string;
  label: string;
  title: string;
  description: string;
  h1: string;
  intro: string;
  pick: (id: TemplateId) => boolean;
};

export const TEMPLATE_CATEGORIES: TemplateCategory[] = [
  {
    slug: "ats-friendly",
    label: "ATS-friendly",
    title: "ATS-Friendly Resume Templates",
    description: "Resume templates in a single column with plain headings, so hiring software reads them top to bottom. Free to try, PDF and Word.",
    h1: "ATS-friendly resume templates",
    intro:
      "Every template here is one column with standard section headings, the layout hiring software reads most reliably. Lettr's resume checker applies the same rule when it checks your layout. We say what we check; we have not tested against every hiring system, so keep your file plain and your headings standard.",
    pick: (id) => atsLevel(id) === "safe",
  },
  {
    slug: "one-column",
    label: "One column",
    title: "One-Column Resume Templates",
    description: "Single-column resume templates that read top to bottom. Pick a style, add your details, download as PDF or Word.",
    h1: "One-column resume templates",
    intro:
      "One column means your resume reads in a straight line, for people and for software. A few of these use a label column or code-style headings; they are marked so you can choose.",
    pick: (id) => !TWO_COLUMN.has(id),
  },
  {
    slug: "two-column",
    label: "Two column",
    title: "Two-Column Resume Templates",
    description: "Two-column resume templates with a side column for contact, skills and education. Marked so you know where to check big job portals.",
    h1: "Two-column resume templates",
    intro:
      "A side column keeps contact details, skills and education in view. The trade-off: some older hiring systems read columns out of order, so check big job portals before you rely on one. If you are unsure, a one-column template is the safer choice.",
    pick: (id) => TWO_COLUMN.has(id),
  },
  {
    slug: "traditional",
    label: "Traditional",
    title: "Traditional Resume Templates",
    description: "Traditional resume templates with quiet typography, for law, finance, academia and other conservative fields.",
    h1: "Traditional resume templates",
    intro: "Quiet typography, clear hierarchy and nothing to distract. A good fit for conservative fields, senior roles and academic CVs.",
    pick: (id) => STYLE_OF[id] === "Traditional",
  },
  {
    slug: "modern",
    label: "Modern",
    title: "Modern Resume Templates",
    description: "Modern resume templates with bold headings, colour accents and skill chips, still clean enough to read in seconds.",
    h1: "Modern resume templates",
    intro: "Colour accents, stronger headings and a little more personality, while the structure stays easy to read. Change the accent colour to match you.",
    pick: (id) => STYLE_OF[id] === "Modern",
  },
  {
    slug: "creative",
    label: "Creative",
    title: "Creative Resume Templates",
    description: "Creative resume templates with timelines, ribbons and side columns, for design, marketing and personal-brand roles.",
    h1: "Creative resume templates",
    intro: "More visual layouts for roles where presentation counts. Some use a side column, so each card says how it reads in hiring software.",
    pick: (id) => STYLE_OF[id] === "Creative",
  },
  {
    slug: "free",
    label: "Free",
    title: "Free Resume Templates",
    description: "Free resume templates you can use today: build, edit and download without paying.",
    h1: "Free resume templates",
    intro: "These templates are free to use. Try any other template with your own details before you decide.",
    pick: (id) => isTemplateFree(id),
  },
];

export function templatesIn(c: TemplateCategory): TemplateId[] {
  return TEMPLATE_IDS.filter(c.pick);
}

/** Categories with at least two templates. Thinner ones are not published. */
export function publishedCategories(): TemplateCategory[] {
  return TEMPLATE_CATEGORIES.filter((c) => templatesIn(c).length >= 2);
}

export function getCategory(slug: string): TemplateCategory | undefined {
  return publishedCategories().find((c) => c.slug === slug);
}
