/* eslint-disable @next/next/no-img-element -- resume photos are user-uploaded data URLs, not optimisable assets */
import { Ordered, Sec } from "@/components/templates/Ordered";
import { Rich } from "@/components/templates/Rich";
import { customSections, type ResumeData, type ExperienceEntry } from "@/lib/types";
import { ExtraSectionsPreview, coCls } from "@/components/ResumeEditor";
import { contactParts } from "@/lib/contact";
import { SkillsPreview } from "@/components/templates/Skills";
import { EarlierRoles } from "@/components/templates/EarlierRoles";
import { GroupHeading } from "@/components/templates/GroupHeading";

/**
 * Templates added in the Oct 2026 batch: Ribbon, Split, Scholar, Fresher,
 * Grid and Spotlight. Each one has a matching PDF version in
 * components/templates/NewPdfs.tsx - keep the two in step.
 *
 * Colours come from the --seal / --seal-soft variables that ResumePreview
 * sets from the user's accent colour.
 */

const flags = (d: ResumeData) => ({
  showDividers: d.customization?.showDividers ?? true,
  indent: d.customization?.indentBullets ?? true,
  photo: d.customization?.showPhoto ? d.customization?.photoDataUrl : undefined,
});

const contactItems = (d: ResumeData) =>
  contactParts(d.contact);

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "YN";

function Bullets({ items, indent, marker = "•" }: { items: string[]; indent: boolean; marker?: string }) {
  return (
    <ul className="mt-1 space-y-0.5">
      {items.filter(Boolean).map((b, i) => (
        <li key={i} className={indent ? "text-sm pl-4 relative" : "text-sm"}>
          <span aria-hidden="true" className={indent ? "absolute left-0 text-seal" : "text-seal"}>
            {indent ? marker : `${marker} `}
          </span>
          <Rich t={b} />
        </li>
      ))}
    </ul>
  );
}

function Job({ data, exp, indent, stacked = false }: { data: ResumeData; exp: ExperienceEntry; indent: boolean; stacked?: boolean }) {
  return (
    <div className="mt-3">
      <GroupHeading exp={exp} />
      <div className="flex justify-between gap-3 text-sm">
        <span className="font-semibold">
          {exp.role || "Role"}
          {!stacked && exp.company && <span className={`font-normal ${coCls(data, "text-ink-soft")}`}> · {exp.company}</span>}
        </span>
        <span className="text-xs text-ink-soft whitespace-nowrap">
          {exp.startDate} – {exp.endDate}
        </span>
      </div>
      {stacked && exp.company && <p className={`text-xs ${coCls(data, "text-ink-soft")}`}>{exp.company}</p>}
      <EarlierRoles exp={exp} />
      <Bullets items={exp.bullets} indent={indent} />
    </div>
  );
}

// ---------- Ribbon: accent ribbon beside the name, pill-shaped section labels ----------

export function RibbonPreview({ data }: { data: ResumeData }) {
  const { indent, photo } = flags(data);
  const label = "inline-block mt-6 mb-2 px-3 py-1 rounded-full bg-seal text-white text-[11px] font-bold uppercase tracking-wider";
  return (
    <div className="paper-sheet rounded-sm mx-auto max-w-[var(--sheet-max,42rem)] p-10" style={{ fontFamily: "var(--font-sans)" }}>
      <div className="flex items-center gap-4">
        <span aria-hidden="true" className="w-2 self-stretch rounded-full bg-seal" />
        {photo && <img src={photo} alt="" className="w-16 h-16 rounded-full object-cover shrink-0" />}
        <div className="min-w-0">
          <h2 className="font-display font-bold text-3xl leading-tight">{data.contact.fullName || "Your Name"}</h2>
          <p className="text-xs text-ink-soft mt-1">{contactItems(data).join("  ·  ")}</p>
        </div>
      </div>
      <Ordered c={data.customization}>
      <Sec k="summary">{data.summary && (
        <>
          <h3 className={label}>Profile</h3>
          <p className="text-sm leading-relaxed"><Rich t={data.summary} /></p>
        </>
      )}</Sec>
      <Sec k="experience">{data.experience.length > 0 && (
        <>
          <h3 className={label}>Experience</h3>
          {data.experience.map((e) => <Job key={e.id} data={data} exp={e} indent={indent} />)}
        </>
      )}</Sec>
      <Sec k="education">{data.education.length > 0 && (
        <>
          <h3 className={label}>Education</h3>
          {data.education.map((e) => (
            <div key={e.id} className="flex justify-between gap-3 text-sm mt-1">
              <span><span className="font-semibold">{e.degree || "Degree"}</span>{e.school && <span className="text-ink-soft"> · {e.school}</span>}</span>
              <span className="text-xs text-ink-soft whitespace-nowrap">{e.startDate} – {e.endDate}</span>
            </div>
          ))}
        </>
      )}</Sec>
      <Sec k="skills">{data.skills.length > 0 && (
        <>
          <h3 className={label}>Skills</h3>
          <SkillsPreview data={data} template="ribbon" sep="  ·  " />
        </>
      )}</Sec>
      <Sec k="projects"><ExtraSectionsPreview data={data} headingClassName={label + " block w-fit"} only={["projects"]} /></Sec>
      <Sec k="certifications"><ExtraSectionsPreview data={data} headingClassName={label + " block w-fit"} only={["certifications"]} /></Sec>
      <Sec k="achievements"><ExtraSectionsPreview data={data} headingClassName={label + " block w-fit"} only={["achievements"]} /></Sec>
      <Sec k="languages"><ExtraSectionsPreview data={data} headingClassName={label + " block w-fit"} only={["languages"]} /></Sec>
      <Sec k="custom"><ExtraSectionsPreview data={data} headingClassName={label + " block w-fit"} only={["custom"]} /></Sec>
      </Ordered>
    </div>
  );
}

// ---------- Split: header across the top, main column left, light details column right ----------

export function SplitPreview({ data }: { data: ResumeData }) {
  const { indent, photo, showDividers } = flags(data);
  const main = `text-xs uppercase tracking-widest font-bold text-seal mt-5 mb-1 ${showDividers ? "pb-1 border-b border-rule" : ""}`;
  const side = "text-[10px] uppercase tracking-widest font-bold text-seal mt-5 mb-1.5";
  return (
    <div className="paper-sheet rounded-sm mx-auto max-w-[var(--sheet-max,42rem)] overflow-hidden" style={{ fontFamily: "var(--font-sans)" }}>
      <div className="px-8 pt-8 pb-5 flex items-center gap-4 border-b-4 border-seal">
        {photo && <img src={photo} alt="" className="w-16 h-16 rounded-full object-cover shrink-0" />}
        <h2 className="font-display font-bold text-3xl leading-tight">{data.contact.fullName || "Your Name"}</h2>
      </div>
      <div className="grid grid-cols-[1.75fr_1fr]">
        <div className="px-8 pb-8">
          <Ordered c={data.customization}>
          <Sec k="summary">{data.summary && (
            <>
              <h3 className={main}>Summary</h3>
              <p className="text-sm leading-relaxed"><Rich t={data.summary} /></p>
            </>
          )}</Sec>
          <Sec k="experience">{data.experience.length > 0 && (
            <>
              <h3 className={main}>Experience</h3>
              {data.experience.map((e) => <Job key={e.id} data={data} exp={e} indent={indent} stacked />)}
            </>
          )}</Sec>
          <Sec k="projects"><ExtraSectionsPreview data={data} headingClassName={main} only={["projects"]} /></Sec>
          <Sec k="achievements"><ExtraSectionsPreview data={data} headingClassName={main} only={["achievements"]} /></Sec>
          <Sec k="custom"><ExtraSectionsPreview data={data} headingClassName={main} only={["custom"]} /></Sec>
          </Ordered>
        </div>
        <div className="bg-seal-soft px-6 pb-8">
          <h3 className={side}>Contact</h3>
          <div className="space-y-0.5 text-xs break-words">
            {contactItems(data).map((c) => <p key={c}>{c}</p>)}
          </div>
          <Ordered c={data.customization}>
          <Sec k="skills">{data.skills.length > 0 && (
            <>
              <h3 className={side}>Skills</h3>
              <ul className="space-y-0.5 text-xs">
                {data.skills.map((s) => <li key={s}>{s}</li>)}
              </ul>
            </>
          )}</Sec>
          <Sec k="education">{data.education.length > 0 && (
            <>
              <h3 className={side}>Education</h3>
              {data.education.map((e) => (
                <div key={e.id} className="text-xs mb-2">
                  <p className="font-semibold">{e.degree}</p>
                  <p className="text-ink-soft">{e.school}</p>
                  <p className="text-ink-soft text-[10px]">{e.startDate} – {e.endDate}</p>
                </div>
              ))}
            </>
          )}</Sec>
          </Ordered>
          <div className="text-xs [&_p]:text-xs [&_li]:text-xs">
            <Ordered c={data.customization}>
            <Sec k="certifications"><ExtraSectionsPreview data={data} headingClassName={side} only={["certifications"]} /></Sec>
            <Sec k="languages"><ExtraSectionsPreview data={data} headingClassName={side} only={["languages"]} /></Sec>
            </Ordered>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- Scholar: centred, academic, education first ----------

export function ScholarPreview({ data }: { data: ResumeData }) {
  const { indent } = flags(data);
  const heading =
    "flex items-center gap-3 mt-6 mb-2 text-[11px] uppercase tracking-[0.2em] font-semibold text-seal before:flex-1 before:h-px before:bg-rule after:flex-1 after:h-px after:bg-rule";
  return (
    <div className="paper-sheet rounded-sm mx-auto max-w-[var(--sheet-max,42rem)] p-10" style={{ fontFamily: "var(--font-sans)" }}>
      <div className="text-center">
        <h2 className="font-display text-3xl tracking-wide">{data.contact.fullName || "Your Name"}</h2>
        <p className="text-xs text-ink-soft mt-2">{contactItems(data).join("  |  ")}</p>
      </div>
      <Ordered c={data.customization}>
      <Sec k="summary">{data.summary && (
        <>
          <h3 className={heading}>Profile</h3>
          <p className="text-sm leading-relaxed text-center"><Rich t={data.summary} /></p>
        </>
      )}</Sec>
      <Sec k="education">{data.education.length > 0 && (
        <>
          <h3 className={heading}>Education</h3>
          {data.education.map((e) => (
            <div key={e.id} className="flex justify-between gap-3 text-sm mt-1.5">
              <span><span className="font-semibold">{e.school || "School"}</span>{e.degree && <span className="italic"> — {e.degree}</span>}</span>
              <span className="text-xs text-ink-soft whitespace-nowrap">{e.startDate} – {e.endDate}</span>
            </div>
          ))}
        </>
      )}</Sec>
      <Sec k="experience">{data.experience.length > 0 && (
        <>
          <h3 className={heading}>Experience</h3>
          {data.experience.map((e) => <Job key={e.id} data={data} exp={e} indent={indent} />)}
        </>
      )}</Sec>
      <Sec k="projects"><ExtraSectionsPreview data={data} headingClassName={heading} only={["projects"]} /></Sec>
      <Sec k="certifications"><ExtraSectionsPreview data={data} headingClassName={heading} only={["certifications"]} /></Sec>
      <Sec k="achievements"><ExtraSectionsPreview data={data} headingClassName={heading} only={["achievements"]} /></Sec>
      <Sec k="custom"><ExtraSectionsPreview data={data} headingClassName={heading} only={["custom"]} /></Sec>
      <Sec k="skills">{data.skills.length > 0 && (
        <>
          <h3 className={heading}>Skills</h3>
          <SkillsPreview data={data} template="scholar" sep="  ·  " plainClass="text-sm text-center whitespace-pre-line" />
        </>
      )}</Sec>
      <Sec k="languages"><ExtraSectionsPreview data={data} headingClassName={heading} variant="center" only={["languages"]} /></Sec>
      </Ordered>
    </div>
  );
}

// ---------- Fresher: education, projects and skills before experience ----------

export function FresherPreview({ data }: { data: ResumeData }) {
  const { indent, photo, showDividers } = flags(data);
  const heading = `text-xs uppercase tracking-wide font-bold text-seal mt-5 mb-1.5 ${showDividers ? "pb-1 border-b-2 border-seal-soft" : ""}`;
  return (
    <div className="paper-sheet rounded-sm mx-auto max-w-[var(--sheet-max,42rem)] p-9" style={{ fontFamily: "var(--font-sans)" }}>
      <div className="flex items-center gap-4 pb-4 border-b-2 border-seal">
        {photo && <img src={photo} alt="" className="w-16 h-16 rounded-full object-cover shrink-0" />}
        <div className="min-w-0">
          <h2 className="font-display font-bold text-2xl">{data.contact.fullName || "Your Name"}</h2>
          <p className="text-xs text-ink-soft mt-1">{contactItems(data).join("  •  ")}</p>
        </div>
      </div>
      <Ordered c={data.customization}>
      <Sec k="summary">{data.summary && (
        <>
          <h3 className={heading}>Career objective</h3>
          <p className="text-sm leading-relaxed"><Rich t={data.summary} /></p>
        </>
      )}</Sec>
      <Sec k="education">{data.education.length > 0 && (
        <>
          <h3 className={heading}>Education</h3>
          {data.education.map((e) => (
            <div key={e.id} className="flex justify-between gap-3 text-sm mt-1">
              <span><span className="font-semibold">{e.degree || "Degree"}</span>{e.school && <span> — {e.school}</span>}</span>
              <span className="text-xs text-ink-soft whitespace-nowrap">{e.startDate} – {e.endDate}</span>
            </div>
          ))}
        </>
      )}</Sec>
      <Sec k="projects"><ExtraSectionsPreview data={data} headingClassName={heading} only={["projects"]} /></Sec>
      <Sec k="skills">{data.skills.length > 0 && (
        <>
          <h3 className={heading}>Skills</h3>
          <SkillsPreview data={data} template="fresher" sep="  ·  " chipClass="text-xs bg-seal-soft rounded px-2 py-0.5" />
        </>
      )}</Sec>
      <Sec k="experience">{data.experience.length > 0 && (
        <>
          <h3 className={heading}>Internships & experience</h3>
          {data.experience.map((e) => <Job key={e.id} data={data} exp={e} indent={indent} />)}
        </>
      )}</Sec>
      <Sec k="certifications"><ExtraSectionsPreview data={data} headingClassName={heading} only={["certifications"]} /></Sec>
      <Sec k="achievements"><ExtraSectionsPreview data={data} headingClassName={heading} only={["achievements"]} /></Sec>
      <Sec k="languages"><ExtraSectionsPreview data={data} headingClassName={heading} only={["languages"]} /></Sec>
      <Sec k="custom"><ExtraSectionsPreview data={data} headingClassName={heading} only={["custom"]} /></Sec>
      </Ordered>
    </div>
  );
}

// ---------- Grid: section labels in a left column, content on the right ----------

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_1fr] gap-5 border-t border-rule pt-3 mt-4">
      <h3 className="text-[11px] uppercase tracking-widest font-bold text-seal pt-0.5">{label}</h3>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function GridPreview({ data }: { data: ResumeData }) {
  const { indent, photo } = flags(data);
  return (
    <div className="paper-sheet rounded-sm mx-auto max-w-[var(--sheet-max,42rem)] p-10" style={{ fontFamily: "var(--font-sans)" }}>
      <div className="grid grid-cols-[110px_1fr] gap-5 items-end">
        {photo ? <img src={photo} alt="" className="w-20 h-20 rounded-sm object-cover" /> : <span className="block w-10 h-1 bg-seal mb-3" />}
        <div>
          <h2 className="font-display font-bold text-3xl leading-tight">{data.contact.fullName || "Your Name"}</h2>
          <p className="text-xs text-ink-soft mt-1">{contactItems(data).join("   ")}</p>
        </div>
      </div>
      <Ordered c={data.customization}>
      <Sec k="summary">{data.summary && <Row label="Profile"><p className="text-sm leading-relaxed"><Rich t={data.summary} /></p></Row>}</Sec>
      <Sec k="experience">{data.experience.length > 0 && (
        <Row label="Experience">
          <div className="-mt-3">{data.experience.map((e) => <Job key={e.id} data={data} exp={e} indent={indent} stacked />)}</div>
        </Row>
      )}</Sec>
      <Sec k="education">{data.education.length > 0 && (
        <Row label="Education">
          {data.education.map((e) => (
            <div key={e.id} className="text-sm mb-1.5">
              <p className="font-semibold">{e.degree || "Degree"}</p>
              <p className="text-xs text-ink-soft">{e.school} · {e.startDate} – {e.endDate}</p>
            </div>
          ))}
        </Row>
      )}</Sec>
      <Sec k="skills">{data.skills.length > 0 && <Row label="Skills"><SkillsPreview data={data} template="grid" sep=", " /></Row>}</Sec>
      </Ordered>
      <div className="[&_h3]:hidden">
        {(["projects", "certifications", "achievements", "languages"] as const).map((k) => {
          const has =
            k === "projects" ? (data.projects ?? []).some((p) => p.name.trim() || p.description.trim())
            : k === "certifications" ? (data.certifications ?? []).some((c) => c.name.trim())
            : k === "achievements" ? (data.achievements ?? []).some((a) => a.trim())
            : (data.languages ?? []).some((l) => l.trim());
          if (!has) return null;
          return (
            <Row key={k} label={k[0].toUpperCase() + k.slice(1)}>
              <div className="-mt-2">
                <ExtraSectionsPreview data={data} headingClassName="" only={[k]} />
              </div>
            </Row>
          );
        })}
        {customSections(data).map((s) => (
          <Row key={s.id} label={s.heading}>
            <div className="-mt-2">
              <ExtraSectionsPreview data={{ ...data, customSections: [s] }} headingClassName="" only={["custom"]} />
            </div>
          </Row>
        ))}
      </div>
    </div>
  );
}

// ---------- Spotlight: tinted header card with initials, summary called out ----------

export function SpotlightPreview({ data }: { data: ResumeData }) {
  const { indent, photo, showDividers } = flags(data);
  const heading = `flex items-center gap-2 text-sm font-bold text-ink mt-6 mb-1.5 before:w-2 before:h-2 before:rounded-full before:bg-seal ${showDividers ? "" : ""}`;
  return (
    <div className="paper-sheet rounded-sm mx-auto max-w-[var(--sheet-max,42rem)] p-8" style={{ fontFamily: "var(--font-sans)" }}>
      <div className="bg-seal-soft rounded-2xl p-6 flex items-center gap-5">
        {photo ? (
          <img src={photo} alt="" className="w-20 h-20 rounded-full object-cover shrink-0" />
        ) : (
          <span className="w-16 h-16 rounded-full bg-seal text-white font-display font-bold text-xl flex items-center justify-center shrink-0">
            {initials(data.contact.fullName)}
          </span>
        )}
        <div className="min-w-0">
          <h2 className="font-display font-bold text-2xl leading-tight">{data.contact.fullName || "Your Name"}</h2>
          <p className="text-xs text-ink-soft mt-1.5 leading-relaxed">{contactItems(data).join("  ·  ")}</p>
        </div>
      </div>
      <Ordered c={data.customization}>
      <Sec k="summary">{data.summary && (
        <p className="mt-5 text-[15px] leading-relaxed border-l-4 border-seal pl-4 italic"><Rich t={data.summary} /></p>
      )}</Sec>
      <Sec k="experience">{data.experience.length > 0 && (
        <>
          <h3 className={heading}>Experience</h3>
          {data.experience.map((e) => <Job key={e.id} data={data} exp={e} indent={indent} />)}
        </>
      )}</Sec>
      <Sec k="education">{data.education.length > 0 && (
        <>
          <h3 className={heading}>Education</h3>
          {data.education.map((e) => (
            <div key={e.id} className="flex justify-between gap-3 text-sm mt-1">
              <span><span className="font-semibold">{e.degree || "Degree"}</span>{e.school && <span className="text-ink-soft"> · {e.school}</span>}</span>
              <span className="text-xs text-ink-soft whitespace-nowrap">{e.startDate} – {e.endDate}</span>
            </div>
          ))}
        </>
      )}</Sec>
      <Sec k="skills">{data.skills.length > 0 && (
        <>
          <h3 className={heading}>Skills</h3>
          <SkillsPreview data={data} template="spotlight" sep="  ·  " chipClass="text-xs border border-seal text-seal rounded-full px-2.5 py-0.5" />
        </>
      )}</Sec>
      <Sec k="projects"><ExtraSectionsPreview data={data} headingClassName={heading} only={["projects"]} /></Sec>
      <Sec k="certifications"><ExtraSectionsPreview data={data} headingClassName={heading} only={["certifications"]} /></Sec>
      <Sec k="achievements"><ExtraSectionsPreview data={data} headingClassName={heading} only={["achievements"]} /></Sec>
      <Sec k="languages"><ExtraSectionsPreview data={data} headingClassName={heading} only={["languages"]} /></Sec>
      <Sec k="custom"><ExtraSectionsPreview data={data} headingClassName={heading} only={["custom"]} /></Sec>
      </Ordered>
    </div>
  );
}

// ---------- Four more two-column templates: Highlights, Rail, Portrait, Hairline ----------
// Same section order, photo, accent and company-name rules as the others. PDF twins are in NewPdfs.tsx.

const SHEET = "paper-sheet rounded-sm mx-auto max-w-[var(--sheet-max,42rem)] overflow-hidden";
const mainHead = (showDividers: boolean) =>
  `text-xs uppercase tracking-widest font-bold text-seal mt-5 mb-1 ${showDividers ? "pb-1 border-b border-rule" : ""}`;
const sideHead = "text-[10px] uppercase tracking-widest font-bold text-seal mt-5 mb-1.5";

function SummaryBlock({ data, h }: { data: ResumeData; h: string }) {
  if (!data.summary) return null;
  return (
    <>
      <h3 className={h}>Summary</h3>
      <p className="text-sm leading-relaxed"><Rich t={data.summary} /></p>
    </>
  );
}

function ExperienceBlock({ data, h, indent, stacked = false }: { data: ResumeData; h: string; indent: boolean; stacked?: boolean }) {
  if (data.experience.length === 0) return null;
  return (
    <>
      <h3 className={h}>Experience</h3>
      {data.experience.map((e) => <Job key={e.id} data={data} exp={e} indent={indent} stacked={stacked} />)}
    </>
  );
}

function SideSkills({ data, h }: { data: ResumeData; h: string }) {
  if (data.skills.length === 0) return null;
  return (
    <>
      <h3 className={h}>Skills</h3>
      <ul className="space-y-0.5 text-xs">
        {data.skills.map((s) => <li key={s}>{s}</li>)}
      </ul>
    </>
  );
}

function SideEducation({ data, h }: { data: ResumeData; h: string }) {
  if (data.education.length === 0) return null;
  return (
    <>
      <h3 className={h}>Education</h3>
      {data.education.map((e) => (
        <div key={e.id} className="text-xs mb-2">
          <p className="font-semibold">{e.degree}</p>
          <p className="text-ink-soft">{e.school}</p>
          <p className="text-ink-soft text-[10px]">{e.startDate} – {e.endDate}</p>
        </div>
      ))}
    </>
  );
}

function SideExtras({ data, h, only }: { data: ResumeData; h: string; only: ("projects" | "certifications" | "achievements" | "languages" | "custom")[] }) {
  return (
    <div className="text-xs [&_p]:text-xs [&_li]:text-xs">
      <ExtraSectionsPreview data={data} headingClassName={h} only={only} />
    </div>
  );
}

function Photo({ photo, size = "w-16 h-16" }: { photo?: string; size?: string }) {
  return photo ? <img src={photo} alt="" className={`${size} rounded-full object-cover shrink-0`} /> : null;
}

// Highlights: name across the top; wide story column on the left; achievements, skills and education on the right.
export function HighlightsPreview({ data }: { data: ResumeData }) {
  const { indent, photo, showDividers } = flags(data);
  const main = mainHead(showDividers);
  return (
    <div className={`${SHEET} p-8`} style={{ fontFamily: "var(--font-sans)" }}>
      <div className="flex items-center gap-4 pb-4 border-b-2 border-seal">
        <Photo photo={photo} />
        <div>
          <h2 className="font-display font-bold text-3xl leading-tight">{data.contact.fullName || "Your Name"}</h2>
          <p className="text-xs text-ink-soft mt-1">{contactItems(data).join("  •  ")}</p>
        </div>
      </div>
      <div className="grid grid-cols-[1.9fr_1fr] gap-6">
        <div>
          <Ordered c={data.customization}>
            <Sec k="summary"><SummaryBlock data={data} h={main} /></Sec>
            <Sec k="experience"><ExperienceBlock data={data} h={main} indent={indent} /></Sec>
            <Sec k="projects"><ExtraSectionsPreview data={data} headingClassName={main} only={["projects"]} /></Sec>
            <Sec k="custom"><ExtraSectionsPreview data={data} headingClassName={main} only={["custom"]} /></Sec>
          </Ordered>
        </div>
        <div className="border-l border-rule pl-5">
          <Ordered c={data.customization}>
            <Sec k="achievements"><SideExtras data={data} h={sideHead} only={["achievements"]} /></Sec>
            <Sec k="skills"><SideSkills data={data} h={sideHead} /></Sec>
            <Sec k="education"><SideEducation data={data} h={sideHead} /></Sec>
            <Sec k="certifications"><SideExtras data={data} h={sideHead} only={["certifications"]} /></Sec>
            <Sec k="languages"><SideExtras data={data} h={sideHead} only={["languages"]} /></Sec>
          </Ordered>
        </div>
      </div>
    </div>
  );
}

// Rail: a narrow tinted rail on the left holds the details; the name and story fill the right.
export function RailPreview({ data }: { data: ResumeData }) {
  const { indent, photo, showDividers } = flags(data);
  const main = mainHead(showDividers);
  return (
    <div className={`${SHEET} grid grid-cols-[1fr_2.2fr]`} style={{ fontFamily: "var(--font-sans)" }}>
      <div className="bg-seal-soft px-5 py-8">
        <Photo photo={photo} size="w-20 h-20" />
        <h3 className={`${sideHead} ${photo ? "" : "!mt-0"}`}>Contact</h3>
        <div className="space-y-0.5 text-xs break-words">
          {contactItems(data).map((c) => <p key={c}>{c}</p>)}
        </div>
        <Ordered c={data.customization}>
          <Sec k="skills"><SideSkills data={data} h={sideHead} /></Sec>
          <Sec k="education"><SideEducation data={data} h={sideHead} /></Sec>
          <Sec k="certifications"><SideExtras data={data} h={sideHead} only={["certifications"]} /></Sec>
          <Sec k="languages"><SideExtras data={data} h={sideHead} only={["languages"]} /></Sec>
        </Ordered>
      </div>
      <div className="px-7 pt-8 pb-8">
        <h2 className="font-display font-bold text-3xl leading-tight">{data.contact.fullName || "Your Name"}</h2>
        <Ordered c={data.customization}>
          <Sec k="summary"><SummaryBlock data={data} h={main} /></Sec>
          <Sec k="experience"><ExperienceBlock data={data} h={main} indent={indent} stacked /></Sec>
          <Sec k="projects"><ExtraSectionsPreview data={data} headingClassName={main} only={["projects"]} /></Sec>
          <Sec k="achievements"><ExtraSectionsPreview data={data} headingClassName={main} only={["achievements"]} /></Sec>
          <Sec k="custom"><ExtraSectionsPreview data={data} headingClassName={main} only={["custom"]} /></Sec>
        </Ordered>
      </div>
    </div>
  );
}

// Portrait: an accent band with the photo (or initials) and name; details in a light left column, story on the right.
export function PortraitPreview({ data }: { data: ResumeData }) {
  const { indent, photo, showDividers } = flags(data);
  const main = mainHead(showDividers);
  return (
    <div className={SHEET} style={{ fontFamily: "var(--font-sans)" }}>
      <div className="bg-seal text-white px-8 py-6 flex items-center gap-5">
        {photo ? (
          <Photo photo={photo} size="w-20 h-20" />
        ) : (
          <span aria-hidden="true" className="w-20 h-20 rounded-full bg-white/20 font-display font-bold text-2xl flex items-center justify-center shrink-0">
            {initials(data.contact.fullName)}
          </span>
        )}
        <div>
          <h2 className="font-display font-bold text-3xl leading-tight">{data.contact.fullName || "Your Name"}</h2>
          <p className="text-xs opacity-90 mt-1">{contactItems(data).join("  •  ")}</p>
        </div>
      </div>
      <div className="grid grid-cols-[1fr_2fr]">
        <div className="bg-seal-soft px-5 pb-8">
          <Ordered c={data.customization}>
            <Sec k="skills"><SideSkills data={data} h={sideHead} /></Sec>
            <Sec k="education"><SideEducation data={data} h={sideHead} /></Sec>
            <Sec k="certifications"><SideExtras data={data} h={sideHead} only={["certifications"]} /></Sec>
            <Sec k="languages"><SideExtras data={data} h={sideHead} only={["languages"]} /></Sec>
          </Ordered>
        </div>
        <div className="px-7 pb-8">
          <Ordered c={data.customization}>
            <Sec k="summary"><SummaryBlock data={data} h={main} /></Sec>
            <Sec k="experience"><ExperienceBlock data={data} h={main} indent={indent} stacked /></Sec>
            <Sec k="projects"><ExtraSectionsPreview data={data} headingClassName={main} only={["projects"]} /></Sec>
            <Sec k="achievements"><ExtraSectionsPreview data={data} headingClassName={main} only={["achievements"]} /></Sec>
            <Sec k="custom"><ExtraSectionsPreview data={data} headingClassName={main} only={["custom"]} /></Sec>
          </Ordered>
        </div>
      </div>
    </div>
  );
}

// Hairline: centred name, then two plain columns split by a thin vertical line. No tint.
export function HairlinePreview({ data }: { data: ResumeData }) {
  const { indent, photo, showDividers } = flags(data);
  const main = mainHead(showDividers);
  return (
    <div className={`${SHEET} p-8`} style={{ fontFamily: "var(--font-sans)" }}>
      <div className="text-center pb-4 border-b border-rule">
        {photo && <div className="flex justify-center mb-2"><Photo photo={photo} /></div>}
        <h2 className="font-display font-bold text-3xl leading-tight">{data.contact.fullName || "Your Name"}</h2>
        <p className="text-xs text-ink-soft mt-1">{contactItems(data).join("  •  ")}</p>
      </div>
      <div className="grid grid-cols-[1.6fr_1fr]">
        <div className="pr-6 border-r border-rule">
          <Ordered c={data.customization}>
            <Sec k="summary"><SummaryBlock data={data} h={main} /></Sec>
            <Sec k="experience"><ExperienceBlock data={data} h={main} indent={indent} stacked /></Sec>
            <Sec k="projects"><ExtraSectionsPreview data={data} headingClassName={main} only={["projects"]} /></Sec>
            <Sec k="custom"><ExtraSectionsPreview data={data} headingClassName={main} only={["custom"]} /></Sec>
          </Ordered>
        </div>
        <div className="pl-6">
          <Ordered c={data.customization}>
            <Sec k="skills"><SideSkills data={data} h={sideHead} /></Sec>
            <Sec k="education"><SideEducation data={data} h={sideHead} /></Sec>
            <Sec k="achievements"><SideExtras data={data} h={sideHead} only={["achievements"]} /></Sec>
            <Sec k="certifications"><SideExtras data={data} h={sideHead} only={["certifications"]} /></Sec>
            <Sec k="languages"><SideExtras data={data} h={sideHead} only={["languages"]} /></Sec>
          </Ordered>
        </div>
      </div>
    </div>
  );
}
