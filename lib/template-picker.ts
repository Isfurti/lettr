import { isTemplateFree, type TemplateId } from "./templates";

/**
 * "Help me pick a template": three answers in, two templates out.
 * Plain rules, no AI. Every id comes from TEMPLATE_IDS, so a renamed
 * template is a compile error here.
 */
export type Stage = "fresher" | "experienced" | "senior";
export type Field = "tech" | "business" | "creative" | "academic";
export type Priority = "safe" | "stand-out";

export type Pick = { id: TemplateId; reason: string };

const SAFE: Record<Stage, TemplateId> = { fresher: "fresher", experienced: "classic", senior: "executive" };
const BOLD: Record<Stage, TemplateId> = { fresher: "modern", experienced: "modern", senior: "bold" };

const BY_FIELD: Partial<Record<Field, TemplateId>> = {
  tech: "technical",
  academic: "scholar",
  creative: "spotlight",
};

export function pickTemplates(stage: Stage, field: Field, priority: Priority): Pick[] {
  const picks: Pick[] = [];
  const add = (id: TemplateId, reason: string) => {
    if (!picks.some((p) => p.id === id) && picks.length < 2) picks.push({ id, reason });
  };

  if (priority === "safe") {
    add(SAFE[stage], stage === "fresher" ? "Education, projects and skills come first, in a single column job sites read well." : stage === "senior" ? "Refined and single column. Reads as senior and stays easy for software." : "Plain single column. The safest choice for hiring software.");
    const fieldPick = BY_FIELD[field];
    if (fieldPick === "scholar" || fieldPick === "technical") add(fieldPick, field === "academic" ? "Education first, centred and calm, for academic and research roles." : "Built for engineers, with a code-inspired structure that still reads cleanly.");
    add("minimal", "No colour, pure type. Built for maximum parser safety.");
    add("classic", "Understated serif headings with hairline rules.");
  } else {
    const fieldPick = BY_FIELD[field];
    if (fieldPick) add(fieldPick, field === "tech" ? "Built for engineers, and distinctive without being loud." : field === "academic" ? "Calm and structured, with education first." : "A tinted header card calls out you and your summary.");
    add(BOLD[stage], stage === "senior" ? "Large name and heavy section blocks. Built to be noticed." : "A dark header band and rounded skill chips. Modern and friendly.");
    add("ribbon", "A bold accent ribbon beside your name and pill-shaped section labels.");
    add("sidebar", "Two columns with a coloured rail. Eye-catching, though a single column is safer for software.");
  }
  // Never send someone only to Pro templates: if neither pick is free, the second becomes the free one that fits.
  if (!picks.some((p) => isTemplateFree(p.id))) {
    picks[1] = priority === "safe"
      ? { id: "classic", reason: "Free, and plain single column that hiring software reads well." }
      : { id: "modern", reason: "Free. A dark header band and rounded skill chips, modern without being loud." };
  }
  return picks;
}
