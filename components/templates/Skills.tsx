import { joinSkills } from "@/lib/resume-sections";
import { skillChipsOn } from "@/lib/customization";
import type { ResumeData } from "@/lib/types";

/**
 * The main-column skills block for the on-screen preview: chips or a plain line, by the "Skills as
 * chips" switch (or the template's own look when the person has not chosen). Skills in labelled
 * groups always print as lines. Sidebar skill lists are left to their templates.
 */
export function SkillsPreview({
  data,
  template,
  sep,
  plainClass = "text-sm whitespace-pre-line",
  chipClass = "text-xs bg-seal-soft text-seal-deep px-2 py-0.5 rounded-full",
}: {
  data: ResumeData;
  template: string;
  sep: string;
  plainClass?: string;
  chipClass?: string;
}) {
  if (skillChipsOn(data.customization, template, data.skillsGrouped)) {
    return (
      <div className="flex flex-wrap gap-1.5">
        {data.skills.map((s) => (
          <span key={s} className={chipClass}>
            {s}
          </span>
        ))}
      </div>
    );
  }
  return <p className={plainClass}>{joinSkills(data, sep)}</p>;
}
