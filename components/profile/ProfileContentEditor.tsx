"use client";

import { useEffect, useRef, useState } from "react";
import {
  mergeSections,
  type ImportHow,
  type ProfileContent,
  type ProfileSection,
} from "@/lib/profile-content";

const input =
  "w-full min-h-11 rounded-lg border border-rule bg-white px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-gold";
const label = "block text-sm font-bold mb-1";
const card = "bg-white border border-rule rounded-2xl p-5 sm:p-6";
const kicker = "text-xs font-bold uppercase tracking-[0.08em] text-ink-soft";
const linkBtn = "min-h-11 px-2 text-sm font-bold text-brand-blue underline";

const SECTION_LABEL: Record<ProfileSection, string> = {
  about: "About",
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
const SECTION_ORDER = Object.keys(SECTION_LABEL) as ProfileSection[];
/** Shown ticked when you open Import; Projects and Links are left for you to choose, as in the design. */
const DEFAULT_ON: readonly ProfileSection[] = [
  "about",
  "experience",
  "education",
  "skills",
  "certifications",
  "languages",
  "achievements",
  "customSections",
];

const has = (c: ProfileContent, s: ProfileSection) =>
  typeof c[s] === "string"
    ? (c[s] as string).trim() !== ""
    : (c[s] as unknown[]).length > 0;
const lines = (s: string) => s.split("\n");

/** Trims the text and drops empty bullet lines before it is sent, so typing a new line never costs a bullet. */
function tidy(c: ProfileContent): ProfileContent {
  const b = (x: string[]) => x.map((t) => t.trim()).filter(Boolean);
  return {
    ...c,
    experience: c.experience.map((e) => ({ ...e, bullets: b(e.bullets) })),
    projects: c.projects.map((p) => ({
      ...p,
      ...(p.bullets ? { bullets: b(p.bullets) } : {}),
    })),
    achievements: b(c.achievements),
    customSections: c.customSections.map((s) => ({
      ...s,
      items: s.items.map((i) => ({ ...i, bullets: b(i.bullets) })),
    })),
  };
}

function Chips({
  id,
  title,
  items,
  onChange,
  max,
  placeholder,
}: {
  id: string;
  title: string;
  items: string[];
  onChange: (v: string[]) => void;
  max: number;
  placeholder: string;
}) {
  const [draft, setDraft] = useState("");
  function add() {
    const v = draft.trim();
    if (
      !v ||
      items.length >= max ||
      items.some((x) => x.toLowerCase() === v.toLowerCase())
    ) {
      setDraft("");
      return;
    }
    onChange([...items, v]);
    setDraft("");
  }
  return (
    <div>
      <ul className="flex flex-wrap gap-2 mb-3" aria-label={title}>
        {items.map((s, i) => (
          <li
            key={`${s}-${i}`}
            className="inline-flex items-center gap-1 rounded-lg bg-brand-blue-soft text-brand-blue text-xs font-bold pl-2.5"
          >
            {s}
            <button
              type="button"
              aria-label={`Remove ${s}`}
              onClick={() => onChange(items.filter((_, j) => j !== i))}
              className="w-8 h-8 flex items-center justify-center"
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <label htmlFor={id} className="sr-only">
          {title}
        </label>
        <input
          id={id}
          value={draft}
          maxLength={40}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          className={input}
        />
        <button
          type="button"
          onClick={add}
          disabled={items.length >= max}
          className="min-h-11 rounded-full border border-ink px-4 text-sm font-bold disabled:opacity-50"
        >
          Add
        </button>
      </div>
      <p className="text-xs text-ink-soft mt-1">
        {items.length} of {max}
      </p>
    </div>
  );
}

function Field({
  id,
  title,
  value,
  onChange,
  max,
  hint,
}: {
  id: string;
  title: string;
  value: string;
  onChange: (v: string) => void;
  max: number;
  hint?: string;
}) {
  return (
    <div>
      <label htmlFor={id} className={label}>
        {title}
      </label>
      <input
        id={id}
        value={value}
        maxLength={max}
        onChange={(e) => onChange(e.target.value)}
        className={input}
      />
      {hint && <p className="text-xs text-ink-soft mt-1">{hint}</p>}
    </div>
  );
}

function Bullets({
  id,
  title,
  value,
  onChange,
}: {
  id: string;
  title: string;
  value: string[];
  onChange: (v: string[]) => void;
}) {
  return (
    <div className="sm:col-span-2">
      <label htmlFor={id} className={label}>
        {title}
      </label>
      <textarea
        id={id}
        rows={4}
        value={value.join("\n")}
        onChange={(e) =>
          onChange(
            lines(e.target.value)
              .slice(0, 6)
              .map((l) => l.slice(0, 300)),
          )
        }
        className={input}
      />
      <p className="text-xs text-ink-soft mt-1">
        One point per line, up to 6 points of 300 characters.
      </p>
    </div>
  );
}

const ItemShell = ({
  title,
  onRemove,
  children,
}: {
  title: string;
  onRemove: () => void;
  children: React.ReactNode;
}) => (
  <div className="border-t border-rule first:border-t-0 pt-4 mt-4 first:mt-0 first:pt-0">
    <div className="flex items-center justify-between gap-3 mb-3">
      <p className="font-bold text-sm">{title}</p>
      <button type="button" onClick={onRemove} className={linkBtn}>
        Remove
      </button>
    </div>
    <div className="grid gap-3 sm:grid-cols-2">{children}</div>
  </div>
);

const Head = ({
  title,
  onAdd,
  addLabel,
  disabled,
}: {
  title: string;
  onAdd?: () => void;
  addLabel?: string;
  disabled?: boolean;
}) => (
  <div className="flex items-center justify-between gap-3 mb-3">
    <h3 className={kicker}>{title}</h3>
    {onAdd && (
      <button
        type="button"
        onClick={onAdd}
        disabled={disabled}
        className={`${linkBtn} disabled:opacity-50 disabled:no-underline`}
      >
        {addLabel}
      </button>
    )}
  </div>
);

type ImportState = {
  open: boolean;
  resumeId: string;
  counts: Record<ProfileSection, number> | null;
  imported: ProfileContent | null;
  picked: ProfileSection[];
  how: ImportHow;
  busy: boolean;
  err: string;
};

/**
 * Edit profile → the text the profile page shows (own content), with Import from resume. Nothing is saved until Save changes. Before the first save the
 * page is still drawn from the chosen resume, and this form starts from that resume's sections.
 */
export function ProfileContentEditor({
  initial,
  fromResume,
  version: initialVersion,
  resumes,
  resumeId,
  name,
  takenDown,
}: {
  initial: ProfileContent;
  fromResume: boolean;
  /** The save counter the text was loaded with; sent back on save so an older tab cannot overwrite newer text. */
  version: number;
  resumes: { id: string; title: string }[];
  resumeId: string | null;
  name: string;
  takenDown: boolean;
}) {
  const [c, setC] = useState<ProfileContent>(initial);
  const [dirty, setDirty] = useState(false);
  const [usesResume, setUsesResume] = useState(fromResume);
  const [version, setVersion] = useState(initialVersion);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [imp, setImp] = useState<ImportState>({
    open: false,
    resumeId: resumeId ?? resumes[0]?.id ?? "",
    counts: null,
    imported: null,
    picked: [],
    how: "add",
    busy: false,
    err: "",
  });
  const importBtn = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const impErr = useRef<HTMLParagraphElement>(null);

  const set = <K extends keyof ProfileContent>(k: K, v: ProfileContent[K]) => {
    setC((p) => ({ ...p, [k]: v }));
    setDirty(true);
    setMsg("");
  };
  const upd = <
    K extends
      "experience" | "education" | "projects" | "links" | "certifications",
  >(
    k: K,
    i: number,
    patch: Partial<ProfileContent[K][number]>,
  ) =>
    set(
      k,
      c[k].map((x, j) =>
        j === i ? { ...x, ...patch } : x,
      ) as ProfileContent[K],
    );

  async function save() {
    setBusy(true);
    setErr("");
    setMsg("");
    const res = await fetch("/api/member-profile/content", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: tidy(c), version }),
    }).catch(() => null);
    setBusy(false);
    const body = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok) {
      setErr(body?.error ?? "We couldn't save that. Please try again.");
      return;
    }
    setC(body.content);
    setVersion(body.version);
    setDirty(false);
    setUsesResume(false);
    window.dispatchEvent(new Event("profile-content-saved"));
    setMsg("Saved. Your profile now shows this text.");
  }

  async function openImport() {
    setImp((s) => ({
      ...s,
      open: true,
      err: "",
      counts: null,
      imported: null,
    }));
    await loadCounts(imp.resumeId);
  }
  async function loadCounts(id: string) {
    if (!id) return;
    setImp((s) => ({
      ...s,
      busy: true,
      err: "",
      counts: null,
      imported: null,
    }));
    const res = await fetch("/api/member-profile/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resumeId: id }),
    }).catch(() => null);
    const body = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok || !body.counts || !body.imported) {
      setImp((s) => ({
        ...s,
        busy: false,
        err: body?.error ?? "We couldn't read that resume. Please try again.",
      }));
      return;
    }
    const counts = body.counts as Record<ProfileSection, number>;
    setImp((s) => ({
      ...s,
      busy: false,
      counts,
      imported: body.imported as ProfileContent,
      picked: DEFAULT_ON.filter((k) => counts[k] > 0),
    }));
  }
  // The merge happens here, on the text in the editor, so a half-typed row is never lost and nothing is sent to the server until Save changes.
  function runImport() {
    if (!imp.imported) return;
    const out = mergeSections(c, imp.imported, imp.picked, imp.how);
    const changed = imp.picked.filter(
      (k) => JSON.stringify(out.content[k]) !== JSON.stringify(c[k]),
    ).length;
    setC(out.content);
    if (changed) setDirty(true);
    setImp((s) => ({ ...s, open: false }));
    setMsg(
      changed === 0
        ? "Nothing was imported: those sections already had text and you chose to skip them, or the resume had nothing in them."
        : `Imported ${changed} section${changed === 1 ? "" : "s"}.${out.trimmed ? " Some entries were left out to stay within the limits." : ""} Check them below, then press Save changes.`,
    );
    importBtn.current?.focus();
  }

  // Leaving or reloading with text that is not saved asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // The dialog is a native modal: the page behind it is inert and Tab stays inside. Only opening and closing are handled here.
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (imp.open && !d.open) d.showModal();
    if (!imp.open && d.open) d.close();
  }, [imp.open]);
  // An error in the dialog is announced and focused, so a keyboard user does not land back on the page.
  useEffect(() => {
    if (imp.err) impErr.current?.focus();
  }, [imp.err]);

  const disabled = busy || takenDown;
  const nPicked = imp.picked.length;

  return (
    <section aria-labelledby="content-heading" className="mt-8">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
        <div>
          <h2
            id="content-heading"
            className="font-brand font-extrabold text-2xl"
          >
            Your profile text
          </h2>
          <p className="text-sm text-ink-soft mt-1">
            {usesResume
              ? "Your page shows your resume until you save this text. Edit anything, then press Save changes."
              : "This is what your page shows. Your resumes are not changed."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            ref={importBtn}
            type="button"
            onClick={openImport}
            disabled={disabled || resumes.length === 0}
            className="min-h-11 rounded-full border border-ink px-5 font-extrabold disabled:opacity-50"
          >
            Import from resume
          </button>
          <button
            type="button"
            onClick={save}
            disabled={disabled}
            className="min-h-11 rounded-full bg-gold px-5 font-extrabold text-ink disabled:opacity-50"
          >
            {busy ? "Saving…" : "Save changes"}
          </button>
        </div>
      </div>
      {takenDown && (
        <p className="mb-3 rounded-xl bg-gold-soft px-4 py-3 text-sm font-bold">
          Your profile was taken down, so it can&apos;t be edited right now.
        </p>
      )}
      <p role="status" className="mb-3 font-bold empty:hidden">
        {msg}
      </p>
      <p role="alert" className="mb-3 font-bold text-red-700 empty:hidden">
        {err}
      </p>

      <div className="grid gap-4">
        <div className={card}>
          <Head title="Name and city" />
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <p className={label}>Full name</p>
              <p className="min-h-11 flex items-center">{name}</p>
              <p className="text-xs text-ink-soft">
                Change it in{" "}
                <a
                  href="/settings#account"
                  className="text-brand-blue underline"
                >
                  Settings
                </a>
                .
              </p>
            </div>
            <Field
              id="pc-city"
              title="City"
              value={c.city}
              onChange={(v) => set("city", v)}
              max={80}
              hint="Shown only if “Show my city” is on above."
            />
          </div>
        </div>

        <div className={card}>
          <Head title="About" />
          <label htmlFor="pc-about" className={label}>
            A short summary people see first
          </label>
          <textarea
            id="pc-about"
            rows={4}
            maxLength={1500}
            value={c.about}
            onChange={(e) => set("about", e.target.value)}
            className={input}
          />
          <p className="text-xs text-ink-soft mt-1">{c.about.length} of 1500</p>
        </div>

        <div className={card}>
          <Head
            title="Experience"
            addLabel="+ Add experience"
            disabled={c.experience.length >= 20}
            onAdd={() =>
              set("experience", [
                ...c.experience,
                {
                  role: "",
                  company: "",
                  startDate: "",
                  endDate: "",
                  bullets: [],
                },
              ])
            }
          />
          {c.experience.length === 0 && (
            <p className="text-sm text-ink-soft">Nothing here yet.</p>
          )}
          {c.experience.map((e, i) => (
            <ItemShell
              key={i}
              title={e.role || e.company || `Role ${i + 1}`}
              onRemove={() =>
                set(
                  "experience",
                  c.experience.filter((_, j) => j !== i),
                )
              }
            >
              <Field
                id={`ex-${i}-role`}
                title="Job title"
                value={e.role}
                max={100}
                onChange={(v) => upd("experience", i, { role: v })}
              />
              <Field
                id={`ex-${i}-co`}
                title="Company"
                value={e.company}
                max={100}
                onChange={(v) => upd("experience", i, { company: v })}
              />
              <Field
                id={`ex-${i}-loc`}
                title="Place"
                value={e.location ?? ""}
                max={100}
                onChange={(v) => upd("experience", i, { location: v })}
              />
              <div className="grid grid-cols-2 gap-3">
                <Field
                  id={`ex-${i}-s`}
                  title="From"
                  value={e.startDate}
                  max={30}
                  onChange={(v) => upd("experience", i, { startDate: v })}
                />
                <Field
                  id={`ex-${i}-e`}
                  title="To"
                  value={e.endDate}
                  max={30}
                  onChange={(v) => upd("experience", i, { endDate: v })}
                />
              </div>
              <Bullets
                id={`ex-${i}-b`}
                title="What you did"
                value={e.bullets}
                onChange={(v) => upd("experience", i, { bullets: v })}
              />
            </ItemShell>
          ))}
        </div>

        <div className={card}>
          <Head title="Skills" />
          <Chips
            id="pc-skill"
            title="Add a skill"
            items={c.skills}
            max={60}
            placeholder="e.g. SQL"
            onChange={(v) => set("skills", v)}
          />
        </div>

        <div className={card}>
          <Head
            title="Education"
            addLabel="+ Add education"
            disabled={c.education.length >= 10}
            onAdd={() =>
              set("education", [
                ...c.education,
                { school: "", degree: "", startDate: "", endDate: "" },
              ])
            }
          />
          {c.education.length === 0 && (
            <p className="text-sm text-ink-soft">Nothing here yet.</p>
          )}
          {c.education.map((e, i) => (
            <ItemShell
              key={i}
              title={e.degree || e.school || `Education ${i + 1}`}
              onRemove={() =>
                set(
                  "education",
                  c.education.filter((_, j) => j !== i),
                )
              }
            >
              <Field
                id={`ed-${i}-d`}
                title="Degree"
                value={e.degree}
                max={120}
                onChange={(v) => upd("education", i, { degree: v })}
              />
              <Field
                id={`ed-${i}-s`}
                title="School"
                value={e.school}
                max={120}
                onChange={(v) => upd("education", i, { school: v })}
              />
              <div className="grid grid-cols-2 gap-3">
                <Field
                  id={`ed-${i}-f`}
                  title="From"
                  value={e.startDate}
                  max={30}
                  onChange={(v) => upd("education", i, { startDate: v })}
                />
                <Field
                  id={`ed-${i}-t`}
                  title="To"
                  value={e.endDate}
                  max={30}
                  onChange={(v) => upd("education", i, { endDate: v })}
                />
              </div>
              <Field
                id={`ed-${i}-g`}
                title="Grade"
                value={e.grade ?? ""}
                max={60}
                onChange={(v) => upd("education", i, { grade: v })}
              />
            </ItemShell>
          ))}
        </div>

        <div className={card}>
          <Head
            title="Projects"
            addLabel="+ Add project"
            disabled={c.projects.length >= 10}
            onAdd={() =>
              set("projects", [...c.projects, { name: "", description: "" }])
            }
          />
          {c.projects.length === 0 && (
            <p className="text-sm text-ink-soft">Nothing here yet.</p>
          )}
          {c.projects.map((p, i) => (
            <ItemShell
              key={i}
              title={p.name || `Project ${i + 1}`}
              onRemove={() =>
                set(
                  "projects",
                  c.projects.filter((_, j) => j !== i),
                )
              }
            >
              <Field
                id={`pr-${i}-n`}
                title="Name"
                value={p.name}
                max={100}
                onChange={(v) => upd("projects", i, { name: v })}
              />
              <Field
                id={`pr-${i}-l`}
                title="Link (http:// or https://)"
                value={p.link ?? ""}
                max={300}
                onChange={(v) => upd("projects", i, { link: v })}
                hint="Shown only if “Show my links” is on above."
              />
              <Field
                id={`pr-${i}-t`}
                title="Tools used"
                value={p.tech ?? ""}
                max={120}
                onChange={(v) => upd("projects", i, { tech: v })}
              />
              <div className="sm:col-span-2">
                <label htmlFor={`pr-${i}-d`} className={label}>
                  What it is
                </label>
                <textarea
                  id={`pr-${i}-d`}
                  rows={3}
                  maxLength={600}
                  value={p.description}
                  onChange={(e) =>
                    upd("projects", i, { description: e.target.value })
                  }
                  className={input}
                />
              </div>
            </ItemShell>
          ))}
        </div>

        <div className={card}>
          <Head
            title="Links"
            addLabel="+ Add link"
            disabled={c.links.length >= 10}
            onAdd={() => set("links", [...c.links, { label: "", url: "" }])}
          />
          {c.links.length === 0 && (
            <p className="text-sm text-ink-soft">
              Nothing here yet. Links are shown only if “Show my links” is on
              above.
            </p>
          )}
          {c.links.map((l, i) => (
            <ItemShell
              key={i}
              title={l.label || `Link ${i + 1}`}
              onRemove={() =>
                set(
                  "links",
                  c.links.filter((_, j) => j !== i),
                )
              }
            >
              <Field
                id={`ln-${i}-l`}
                title="Name"
                value={l.label}
                max={40}
                onChange={(v) => upd("links", i, { label: v })}
              />
              <Field
                id={`ln-${i}-u`}
                title="Address (http:// or https://)"
                value={l.url}
                max={300}
                onChange={(v) => upd("links", i, { url: v })}
              />
            </ItemShell>
          ))}
        </div>

        <div className={card}>
          <Head
            title="Certifications"
            addLabel="+ Add certification"
            disabled={c.certifications.length >= 20}
            onAdd={() =>
              set("certifications", [...c.certifications, { name: "" }])
            }
          />
          {c.certifications.length === 0 && (
            <p className="text-sm text-ink-soft">Nothing here yet.</p>
          )}
          {c.certifications.map((x, i) => (
            <ItemShell
              key={i}
              title={x.name || `Certification ${i + 1}`}
              onRemove={() =>
                set(
                  "certifications",
                  c.certifications.filter((_, j) => j !== i),
                )
              }
            >
              <Field
                id={`ce-${i}-n`}
                title="Name"
                value={x.name}
                max={120}
                onChange={(v) => upd("certifications", i, { name: v })}
              />
              <Field
                id={`ce-${i}-i`}
                title="Issued by"
                value={x.issuer ?? ""}
                max={100}
                onChange={(v) => upd("certifications", i, { issuer: v })}
              />
              <Field
                id={`ce-${i}-d`}
                title="Date"
                value={x.date ?? ""}
                max={30}
                onChange={(v) => upd("certifications", i, { date: v })}
              />
            </ItemShell>
          ))}
        </div>

        <div className={card}>
          <Head title="Languages" />
          <Chips
            id="pc-lang"
            title="Add a language"
            items={c.languages}
            max={15}
            placeholder="e.g. Hindi"
            onChange={(v) => set("languages", v)}
          />
        </div>

        <div className={card}>
          <Head title="Achievements" />
          <label htmlFor="pc-ach" className={label}>
            One achievement per line
          </label>
          <textarea
            id="pc-ach"
            rows={4}
            value={c.achievements.join("\n")}
            onChange={(e) =>
              set(
                "achievements",
                lines(e.target.value)
                  .slice(0, 20)
                  .map((l) => l.slice(0, 200)),
              )
            }
            className={input}
          />
          <p className="text-xs text-ink-soft mt-1">
            Up to 20, each up to 200 characters.
          </p>
        </div>

        {c.customSections.length > 0 && (
          <div className={card}>
            <Head title="Your own sections" />
            <ul>
              {c.customSections.map((s, i) => (
                <li
                  key={i}
                  className="flex items-center justify-between gap-3 border-t border-rule first:border-t-0 py-2"
                >
                  <span className="text-sm">
                    <b>{s.heading}</b> · {s.items.length}{" "}
                    {s.items.length === 1 ? "entry" : "entries"}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      set(
                        "customSections",
                        c.customSections.filter((_, j) => j !== i),
                      )
                    }
                    className={linkBtn}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
            <p className="text-xs text-ink-soft mt-2">
              These came from a resume. To change one, edit it in the resume and
              import it again.
            </p>
          </div>
        )}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={disabled}
          className="min-h-11 rounded-full bg-gold px-6 font-extrabold text-ink disabled:opacity-50"
        >
          {busy ? "Saving…" : "Save changes"}
        </button>
        {dirty && (
          <span className="text-sm text-ink-soft">
            You have changes that are not saved yet.
          </span>
        )}
      </div>

      <dialog
        ref={dialog}
        aria-labelledby="import-title"
        onClose={() => setImp((s) => ({ ...s, open: false }))}
        onCancel={(e) => {
          if (imp.busy) e.preventDefault();
          else {
            setImp((s) => ({ ...s, open: false }));
            importBtn.current?.focus();
          }
        }}
        className="m-auto w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-0 shadow-xl backdrop:bg-ink/50"
      >
        {imp.open && (
          <div className="p-6">
            <h2
              id="import-title"
              className="font-brand font-extrabold text-2xl"
            >
              Import from resume
            </h2>
            <p className="mt-1 mb-4 text-sm text-ink-soft">
              Copy sections from a resume into your profile text. Your resume is
              not changed.
            </p>
            <label htmlFor="imp-resume" className={label}>
              Resume
            </label>
            <select
              id="imp-resume"
              value={imp.resumeId}
              disabled={imp.busy}
              onChange={(e) => {
                setImp((s) => ({ ...s, resumeId: e.target.value }));
                void loadCounts(e.target.value);
              }}
              className={`${input} mb-4`}
            >
              {resumes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                </option>
              ))}
            </select>
            <fieldset className="mb-4">
              <legend className="text-xs font-bold mb-1">
                Sections to import
              </legend>
              <div className="rounded-xl border border-rule px-3 py-1">
                {imp.counts === null && (
                  <p className="py-2 text-sm text-ink-soft">
                    {imp.busy ? "Reading your resume…" : "Pick a resume."}
                  </p>
                )}
                {imp.counts &&
                  SECTION_ORDER.filter((s) => imp.counts![s] > 0).map((s) => (
                    <label
                      key={s}
                      className="flex min-h-11 items-center gap-3 text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={imp.picked.includes(s)}
                        onChange={(e) =>
                          setImp((x) => ({
                            ...x,
                            picked: e.target.checked
                              ? [...x.picked, s]
                              : x.picked.filter((y) => y !== s),
                          }))
                        }
                      />
                      <span className="flex-1">
                        {SECTION_LABEL[s]}
                        {s !== "about" ? ` · ${imp.counts![s]}` : ""}
                      </span>
                      {has(c, s) && (
                        <span className="text-xs font-bold text-[#7a5a00]">
                          Already has text
                        </span>
                      )}
                    </label>
                  ))}
                {imp.counts &&
                  SECTION_ORDER.every((s) => imp.counts![s] === 0) && (
                    <p className="py-2 text-sm text-ink-soft">
                      That resume has nothing to import yet.
                    </p>
                  )}
              </div>
            </fieldset>
            <fieldset className="mb-3">
              <legend className="text-xs font-bold mb-1">
                Where a section already has text
              </legend>
              <div className="flex flex-wrap gap-5">
                {(
                  [
                    ["replace", "Replace it"],
                    ["add", "Add to it"],
                    ["skip", "Skip it"],
                  ] as const
                ).map(([v, t]) => (
                  <label
                    key={v}
                    className="flex min-h-11 items-center gap-2 text-sm"
                  >
                    <input
                      type="radio"
                      name="imp-how"
                      checked={imp.how === v}
                      onChange={() => setImp((s) => ({ ...s, how: v }))}
                    />
                    {t}
                  </label>
                ))}
              </div>
            </fieldset>
            <p className="mb-4 text-xs text-ink-soft">
              Your photo, headline, city, email, phone and who can see your
              profile are never changed. You can edit everything after
              importing, and nothing is saved until you press Save changes.
            </p>
            <p
              ref={impErr}
              tabIndex={-1}
              role="alert"
              className="mb-3 font-bold text-red-700 empty:hidden"
            >
              {imp.err}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={imp.busy}
                onClick={() => {
                  setImp((s) => ({ ...s, open: false }));
                  importBtn.current?.focus();
                }}
                className="min-h-11 rounded-full border border-rule px-5 font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={imp.busy || nPicked === 0 || !imp.imported}
                onClick={runImport}
                className="min-h-11 rounded-full bg-gold px-5 font-extrabold text-ink disabled:opacity-50"
              >
                {`Preview and import ${nPicked} section${nPicked === 1 ? "" : "s"}`}
              </button>
            </div>
          </div>
        )}
      </dialog>
    </section>
  );
}
