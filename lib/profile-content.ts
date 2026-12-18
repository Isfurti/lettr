import { z } from "zod";
import type { ResumeData } from "./types";

/**
 * The content a member writes for their profile page ("own content"), kept apart from their resumes. It has no database code, so the
 * editor in the browser and the server use the same rules. Nothing here ever holds an email, phone, photo or date of birth: those come
 * from the account at the moment a page is shown, and only when the member switched them on.
 */

export const CONTENT_MAX_BYTES = 64 * 1024;

/** Control and direction-changing characters never reach a profile: they can hide or reorder text. */
const UNSAFE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
export const stripUnsafe = (s: string) => s.replace(UNSAFE, "");

const text = (max: number) => z.string().max(max).transform(stripUnsafe);
const short = (max: number) => text(max).transform((s) => s.replace(/\s+/g, " ").trim());

/** One web address, http or https only, no spaces. Anything else (javascript:, data:, mailto:) is refused. */
export function cleanUrl(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const s = stripUnsafe(input).trim();
  if (!s || s.length > 300 || /\s/.test(s)) return null;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}
const url = z
  .string()
  .max(300)
  .transform((s, ctx) => {
    const t = s.trim();
    if (t === "") return "";
    const u = cleanUrl(t);
    if (!u) ctx.addIssue({ code: "custom", message: "Use a web address starting with http:// or https://" });
    return u ?? "";
  });

const bullets = z
  .array(text(300).transform((s) => s.trim()))
  .max(6)
  .transform((a) => a.filter(Boolean));

const Experience = z
  .object({ role: short(100), company: short(100), location: short(100).optional(), startDate: short(30), endDate: short(30), bullets })
  .strict();
const Education = z
  .object({ school: short(120), degree: short(120), startDate: short(30), endDate: short(30), grade: short(60).optional() })
  .strict();
const Project = z
  .object({ name: short(100), link: url.optional(), description: text(600).transform((s) => s.trim()), tech: short(120).optional(), bullets: bullets.optional() })
  .strict();
const Link = z.object({ label: short(40), url }).strict();
const Certification = z.object({ name: short(120), issuer: short(100).optional(), date: short(30).optional() }).strict();
const CustomItem = z
  .object({ title: short(100), subtitle: short(100).optional(), startDate: short(30).optional(), endDate: short(30).optional(), bullets })
  .strict();
const CustomSection = z.object({ heading: short(60), items: z.array(CustomItem).max(10) }).strict();

export const ProfileContentSchema = z
  .object({
    about: text(1500).transform((s) => s.trim()),
    city: short(80),
    experience: z.array(Experience).max(20),
    education: z.array(Education).max(10),
    skills: z.array(short(40)).max(60),
    projects: z.array(Project).max(10),
    links: z.array(Link).max(10),
    certifications: z.array(Certification).max(20),
    languages: z.array(short(40)).max(15),
    achievements: z.array(short(200)).max(20),
    customSections: z.array(CustomSection).max(5),
  })
  .strict();

export type ProfileContent = z.infer<typeof ProfileContentSchema>;
export type ProfileSection = Exclude<keyof ProfileContent, "city">;
export const PROFILE_SECTIONS: readonly ProfileSection[] = [
  "about",
  "experience",
  "education",
  "skills",
  "projects",
  "links",
  "certifications",
  "languages",
  "achievements",
  "customSections",
];

export const emptyContent = (): ProfileContent => ({
  about: "",
  city: "",
  experience: [],
  education: [],
  skills: [],
  projects: [],
  links: [],
  certifications: [],
  languages: [],
  achievements: [],
  customSections: [],
});

export type ParsedContent = { ok: true; content: ProfileContent } | { ok: false; error: string };

const SECTION_NAME: Record<string, string> = {
  about: "About",
  city: "City",
  experience: "Experience",
  education: "Education",
  skills: "Skills",
  projects: "Projects",
  links: "Links",
  certifications: "Certifications",
  languages: "Languages",
  achievements: "Achievements",
  customSections: "Your own sections",
};

/** Names the section (and entry) a rule was broken in, so the member knows what to fix. */
function describeIssue(issue: { path: PropertyKey[]; message: string }): string {
  const [section, index] = issue.path;
  const name = SECTION_NAME[String(section)] ?? "Your profile";
  const where = typeof index === "number" ? `${name}, entry ${index + 1}` : name;
  if (issue.message.startsWith("Use a web address")) return `${where}: ${issue.message}`;
  if (/too big|<=|at most/i.test(issue.message)) return `${where}: something is too long or there are too many entries. Shorten it and try again.`;
  return `${where}: that didn't look right.`;
}

const anyText = (...v: (string | undefined)[]) => v.some((x) => (x ?? "").trim() !== "");

/** A row with some text in it but not the part the page needs is refused with a message, never silently dropped. Fully empty rows are dropped. */
function incompleteRow(c: ProfileContent): string | null {
  for (const [i, e] of c.experience.entries()) if (!(e.role || e.company) && (anyText(e.location, e.startDate, e.endDate) || e.bullets.length)) return `Experience, entry ${i + 1}: add a job title or a company.`;
  for (const [i, e] of c.education.entries()) if (!(e.school || e.degree) && anyText(e.startDate, e.endDate, e.grade)) return `Education, entry ${i + 1}: add a school or a degree.`;
  for (const [i, p] of c.projects.entries()) if (!(p.name || p.description) && (anyText(p.link, p.tech) || p.bullets?.length)) return `Projects, entry ${i + 1}: add a name or a description.`;
  for (const [i, l] of c.links.entries()) if (!l.url && l.label) return `Links, entry ${i + 1}: add the web address for "${l.label}", or remove it.`;
  for (const [i, s] of c.customSections.entries()) {
    if (!s.heading && s.items.length) return `Your own sections, entry ${i + 1}: add a heading.`;
    if (s.items.some((it) => !it.title && (anyText(it.subtitle, it.startDate, it.endDate) || it.bullets.length))) return `Your own sections, "${s.heading}": every entry needs a title.`;
  }
  for (const [i, x] of c.certifications.entries()) if (!x.name && anyText(x.issuer, x.date)) return `Certifications, entry ${i + 1}: add a name.`;
  return null;
}

/** Checks content sent by the browser: the exact shape, every length and address, and a total size. Fully empty rows are dropped. */
export function parseContent(raw: unknown): ParsedContent {
  const r = ProfileContentSchema.safeParse(raw);
  if (!r.success) {
    const first = r.error.issues[0];
    return { ok: false, error: first ? describeIssue(first) : "That didn't look right. Please check and try again." };
  }
  const bad = incompleteRow(r.data);
  if (bad) return { ok: false, error: bad };
  const c = dropBlank(r.data);
  if (Buffer.byteLength(JSON.stringify(c), "utf8") > CONTENT_MAX_BYTES) return { ok: false, error: "That is too much text for one profile. Shorten it a little." };
  return { ok: true, content: c };
}

function dropBlank(c: ProfileContent): ProfileContent {
  return {
    ...c,
    experience: c.experience.filter((e) => e.role || e.company),
    education: c.education.filter((e) => e.school || e.degree),
    skills: c.skills.filter(Boolean),
    projects: c.projects.filter((p) => p.name || p.description),
    links: c.links.filter((l) => l.url),
    certifications: c.certifications.filter((x) => x.name),
    languages: c.languages.filter(Boolean),
    achievements: c.achievements.filter(Boolean),
    customSections: c.customSections.map((s) => ({ ...s, items: s.items.filter((it) => it.title) })).filter((s) => s.heading && s.items.length),
  };
}

/* ---------- Import from a resume ---------- */

/** Cuts to n UTF-16 units (the unit the profile's length rules count in) without leaving half an emoji at the end. */
export function cut(s: string, n: number): string {
  if (s.length <= n) return s;
  const t = s.slice(0, n);
  return /[\ud800-\udbff]$/.test(t) ? t.slice(0, -1) : t;
}
const clip = (s: unknown, n: number) => (typeof s === "string" ? cut(stripUnsafe(s).trim(), n) : "");
const clipBullets = (b: unknown) => (Array.isArray(b) ? b.map((x) => clip(x, 300)).filter(Boolean).slice(0, 6) : []);
const opt = (s: unknown, n: number) => {
  const v = clip(s, n);
  return v ? v : undefined;
};

/** A saved link may lack the scheme ("linkedin.com/in/x"); give it https and keep it only if it then parses. */
function linkFrom(label: string, value: unknown): ProfileContent["links"][number] | null {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return null;
  const u = cleanUrl(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
  return u ? { label, url: u } : null;
}

/** The sections a resume holds, as profile content, with every length cut to the profile's limits. Never email, phone, photo, date of birth or city. */
export function contentFromResume(data: ResumeData): ProfileContent {
  const links = [linkFrom("LinkedIn", data.contact?.linkedin), linkFrom("Website", data.contact?.website)].filter((x): x is NonNullable<typeof x> => Boolean(x));
  return dropBlank({
    about: clip(data.summary, 1500),
    city: "",
    experience: (data.experience ?? []).slice(0, 20).map((e) => ({
      role: clip(e.role, 100),
      company: clip(e.company, 100),
      ...(opt(e.location, 100) ? { location: opt(e.location, 100) } : {}),
      startDate: clip(e.startDate, 30),
      endDate: clip(e.endDate, 30),
      bullets: clipBullets(e.bullets),
    })),
    education: (data.education ?? []).slice(0, 10).map((e) => ({
      school: clip(e.school, 120),
      degree: clip(e.degree, 120),
      startDate: clip(e.startDate, 30),
      endDate: clip(e.endDate, 30),
      ...(opt(e.grade, 60) ? { grade: opt(e.grade, 60) } : {}),
    })),
    skills: (data.skills ?? []).map((s) => clip(s, 40)).filter(Boolean).slice(0, 60),
    projects: (data.projects ?? []).slice(0, 10).map((p) => {
      const link = cleanUrl(p.link);
      return {
        name: clip(p.name, 100),
        ...(link ? { link } : {}),
        description: clip(p.description, 600),
        ...(opt(p.tech, 120) ? { tech: opt(p.tech, 120) } : {}),
        ...(p.bullets?.length ? { bullets: clipBullets(p.bullets) } : {}),
      };
    }),
    links,
    certifications: (data.certifications ?? []).slice(0, 20).map((c) => ({
      name: clip(c.name, 120),
      ...(opt(c.issuer, 100) ? { issuer: opt(c.issuer, 100) } : {}),
      ...(opt(c.date, 30) ? { date: opt(c.date, 30) } : {}),
    })),
    languages: (data.languages ?? []).map((l) => clip(l, 40)).filter(Boolean).slice(0, 15),
    achievements: (data.achievements ?? []).map((a) => clip(a, 200)).filter(Boolean).slice(0, 20),
    customSections: (data.customSections ?? []).slice(0, 5).map((s) => ({
      heading: clip(s.heading, 60),
      items: (s.items ?? []).slice(0, 10).map((i) => ({
        title: clip(i.title, 100),
        ...(opt(i.subtitle, 100) ? { subtitle: opt(i.subtitle, 100) } : {}),
        ...(opt(i.startDate, 30) ? { startDate: opt(i.startDate, 30) } : {}),
        ...(opt(i.endDate, 30) ? { endDate: opt(i.endDate, 30) } : {}),
        bullets: clipBullets(i.bullets),
      })),
    })),
  });
}

export type ImportHow = "replace" | "add" | "skip";

/** Whether a section of the profile already has something in it. */
export function hasSection(c: ProfileContent, s: ProfileSection): boolean {
  const v = c[s];
  return typeof v === "string" ? v.trim() !== "" : v.length > 0;
}

/** How many entries a section would bring in from a resume (About counts 1 when the summary is not empty). */
export function sectionCounts(imported: ProfileContent): Record<ProfileSection, number> {
  const out = {} as Record<ProfileSection, number>;
  for (const s of PROFILE_SECTIONS) {
    const v = imported[s];
    out[s] = typeof v === "string" ? (v.trim() ? 1 : 0) : v.length;
  }
  return out;
}

const CAPS: Record<ProfileSection, number> = { about: 0, experience: 20, education: 10, skills: 60, projects: 10, links: 10, certifications: 20, languages: 15, achievements: 20, customSections: 5 };

/**
 * Brings the chosen sections of an imported resume into the content in the editor. A section that is already filled is replaced, added to or
 * skipped as asked. The city is never touched, and nothing else in the editor is changed or checked (half-typed rows stay as they are). Entries
 * over a section's limit are left out and `trimmed` says so. Used by the editor in the browser; the server checks the result when it is saved.
 */
export function mergeSections(current: ProfileContent, imported: ProfileContent, sections: readonly ProfileSection[], how: ImportHow): { content: ProfileContent; trimmed: boolean } {
  const next: ProfileContent = structuredClone(current);
  let trimmed = false;
  for (const s of sections) {
    if (!PROFILE_SECTIONS.includes(s)) continue;
    const filled = hasSection(current, s);
    if (filled && how === "skip") continue;
    if (s === "about") {
      const add = imported.about.trim();
      if (!add) continue;
      const joined = filled && how === "add" ? `${current.about.trim()}\n\n${add}` : add;
      if (joined.length > 1500) trimmed = true;
      next.about = cut(joined, 1500);
      continue;
    }
    const mine = next as unknown as Record<string, unknown[]>;
    const incoming = imported[s] as unknown[];
    if (!incoming.length) continue;
    if (filled && how === "add") {
      const merged = [...(current[s] as unknown[])];
      for (const item of incoming) {
        if (!merged.some((m) => JSON.stringify(m).toLowerCase() === JSON.stringify(item).toLowerCase())) merged.push(item);
      }
      mine[s] = merged;
    } else {
      mine[s] = incoming;
    }
    if (mine[s].length > CAPS[s]) {
      trimmed = true;
      mine[s] = mine[s].slice(0, CAPS[s]);
    }
  }
  return { content: next, trimmed };
}

/** `mergeSections`, then the same checks a save makes. Keeps the current content when the result would not be accepted. */
export function mergeImport(current: ProfileContent, imported: ProfileContent, sections: readonly ProfileSection[], how: ImportHow): ProfileContent {
  const checked = parseContent(mergeSections(current, imported, sections, how).content);
  return checked.ok ? checked.content : current;
}

/* ---------- To what the page and the PDF draw ---------- */

/** Content as resume data, so the page and the downloaded PDF are drawn by the same code that draws every resume. No contact details, and no links. */
export function contentToResumeData(c: ProfileContent, name: string): ResumeData {
  const id = (p: string, i: number) => `${p}${i}`;
  return {
    contact: { fullName: name, email: "", ...(c.city ? { location: c.city } : {}) },
    summary: c.about,
    experience: c.experience.map((e, i) => ({ id: id("e", i), company: e.company, role: e.role, ...(e.location ? { location: e.location } : {}), startDate: e.startDate, endDate: e.endDate, bullets: e.bullets })),
    education: c.education.map((e, i) => ({ id: id("d", i), school: e.school, degree: e.degree, startDate: e.startDate, endDate: e.endDate, ...(e.grade ? { grade: e.grade } : {}) })),
    skills: c.skills,
    projects: c.projects.map((p, i) => ({ id: id("p", i), name: p.name, ...(p.link ? { link: p.link } : {}), description: p.description, ...(p.tech ? { tech: p.tech } : {}), ...(p.bullets?.length ? { bullets: p.bullets } : {}) })),
    certifications: c.certifications.map((x, i) => ({ id: id("c", i), name: x.name, ...(x.issuer ? { issuer: x.issuer } : {}), ...(x.date ? { date: x.date } : {}) })),
    languages: c.languages,
    achievements: c.achievements,
    customSections: c.customSections.map((s, i) => ({
      id: id("s", i),
      heading: s.heading,
      items: s.items.map((it, j) => ({ id: `${id("s", i)}-${j}`, title: it.title, ...(it.subtitle ? { subtitle: it.subtitle } : {}), ...(it.startDate ? { startDate: it.startDate } : {}), ...(it.endDate ? { endDate: it.endDate } : {}), bullets: it.bullets })),
    })),
  };
}
