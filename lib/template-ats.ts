import type { TemplateId } from "./templates";

/** Templates whose two-column layouts some older systems read out of order. */
export const TWO_COLUMN = new Set<string>(["sidebar", "split", "highlights", "rail", "portrait", "hairline"]);
/** Templates with a label column or unusual section names. */
export const SOFT_LAYOUT = new Set<string>(["grid", "technical"]);

export type AtsLevel = "safe" | "mostly" | "two-column";

/** The same rule the ATS analyst uses for its layout check, so a card and a score never disagree. */
export function atsLevel(id: string): AtsLevel {
  if (TWO_COLUMN.has(id)) return "two-column";
  if (SOFT_LAYOUT.has(id)) return "mostly";
  return "safe";
}

export const ATS_BADGE: Record<AtsLevel, { label: string; note: string }> = {
  safe: { label: "ATS-safe", note: "One column. Tracking systems read it top to bottom." },
  mostly: { label: "Mostly ATS-safe", note: "Label column or code-style headings. Most systems cope." },
  "two-column": { label: "Two-column: check big portals", note: "Some older systems read columns out of order. Check big portals." },
};

export type TemplateStyle = "Traditional" | "Modern" | "Creative";

export const STYLE_OF: Record<TemplateId, TemplateStyle> = {
  classic: "Traditional",
  compact: "Traditional",
  minimal: "Traditional",
  elegant: "Traditional",
  scholar: "Traditional",
  executive: "Traditional",
  modern: "Modern",
  bold: "Modern",
  grid: "Modern",
  technical: "Modern",
  fresher: "Modern",
  sidebar: "Creative",
  timeline: "Creative",
  ribbon: "Creative",
  split: "Creative",
  spotlight: "Creative",
  highlights: "Modern",
  rail: "Modern",
  portrait: "Creative",
  hairline: "Traditional",
};

/**
 * Templates with no place for a photo. Every other template draws the photo when "show photo" is on:
 * tests/template-reach.test.tsx renders all 20 to check this, so the gallery cannot drift from the code.
 */
export const NO_PHOTO = new Set<string>(["scholar"]);

export function photoReady(id: string): boolean {
  return !NO_PHOTO.has(id);
}

export type LayoutFilter = "all" | "one" | "two";
export type StyleFilter = "all" | TemplateStyle;

/** Which templates a set of filters leaves in. */
export function filterTemplates<T extends { id: string; free: boolean }>(
  list: T[],
  f: { layout: LayoutFilter; style: StyleFilter; freeOnly: boolean; photoReady?: boolean },
): T[] {
  return list.filter((t) => {
    if (f.freeOnly && !t.free) return false;
    if (f.photoReady && !photoReady(t.id)) return false;
    if (f.layout === "one" && TWO_COLUMN.has(t.id)) return false;
    if (f.layout === "two" && !TWO_COLUMN.has(t.id)) return false;
    if (f.style !== "all" && STYLE_OF[t.id as TemplateId] !== f.style) return false;
    return true;
  });
}
