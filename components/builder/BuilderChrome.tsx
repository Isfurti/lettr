"use client";

import Link from "next/link";
import { scoreResumeQuality } from "@/lib/resume-score";
import { findBlanks } from "@/lib/blanks";
import type { ResumeData } from "@/lib/types";

export type BuilderTab = { id: string; label: string; pro?: boolean };

/** Pill-style tab row used by both the signed-in and the guest builder. */
export function BuilderTabs({
  tabs,
  active,
  onChange,
  showPro,
  trailing,
}: {
  tabs: BuilderTab[];
  active: string;
  onChange: (id: string) => void;
  /** Show the little "Premium" badge on Premium-only tabs (free plan and guests). */
  showPro: boolean;
  trailing?: React.ReactNode;
}) {
  return (
    <nav aria-label="Builder" className="border-b border-rule bg-cream px-3 sm:px-6 py-2.5 flex items-center gap-2 overflow-x-auto whitespace-nowrap">
      <div role="tablist" aria-label="Builder sections" className="flex items-center gap-1.5">
        {tabs.map((t) => {
          const on = active === t.id;
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={on}
              onClick={() => onChange(t.id)}
              className={`inline-flex items-center gap-1.5 min-h-10 px-4 rounded-full text-sm font-bold shrink-0 transition-colors ${
                on ? "bg-ink text-white" : "text-slate hover:bg-sand"
              }`}
            >
              {t.label}
              {t.pro && showPro && (
                <span className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-full ${on ? "bg-gold text-ink" : "bg-ink text-gold"}`}>
                  Premium
                </span>
              )}
            </button>
          );
        })}
      </div>
      {trailing && <div className="ml-auto pl-2 shrink-0">{trailing}</div>}
    </nav>
  );
}

/** Phones can't fit the form and the preview side by side - let them flip between the two. */
export function MobileViewToggle({
  view,
  setView,
}: {
  view: "form" | "preview";
  setView: (v: "form" | "preview") => void;
}) {
  return (
    <div className="lg:hidden px-3 py-2 bg-cream border-b border-rule">
      <div className="flex p-1 rounded-full bg-sand">
        {(["form", "preview"] as const).map((v) => (
          <button
            key={v}
            onClick={() => setView(v)}
            aria-pressed={view === v}
            className={`flex-1 min-h-10 rounded-full text-sm font-bold transition-colors ${
              view === v ? "bg-white text-ink shadow-[0_2px_6px_rgba(4,22,50,0.12)]" : "text-slate"
            }`}
          >
            {v === "form" ? "Write" : "Preview"}
          </button>
        ))}
      </div>
    </div>
  );
}

export type LettrNote = { key: string; label: string; tip: string };

/** Every improvement tip from the resume score, weakest section first. */
export function getLettrNotes(data: ResumeData): { overall: number; notes: LettrNote[] } {
  const result = scoreResumeQuality(data);
  const notes = [...result.sections]
    .filter((s) => s.tips.length > 0)
    .sort((a, b) => a.score - b.score)
    .flatMap((s) => s.tips.map((tip, i) => ({ key: s.tipSections?.[i] ?? s.key, label: s.label, tip })));
  return { overall: result.overall, notes };
}

/** The live score as a sticker: a dashed circle until 80, then a gold stamp. */
export function ScoreStamp({ score }: { score: number }) {
  if (score >= 80) {
    return (
      <div
        key="stamp"
        aria-label={`Resume score ${score} out of 100`}
        className="stamp-thud w-[96px] h-[96px] rounded-full bg-gold text-ink flex flex-col items-center justify-center rotate-[8deg] shadow-[0_6px_0_var(--gold-deep)]"
      >
        <span className="font-brand font-extrabold text-[34px] leading-none">{score}</span>
        <span className="text-[10px] font-extrabold mt-1">Looking strong</span>
      </div>
    );
  }
  return (
    <div
      aria-label={`Resume score ${score} out of 100`}
      className="w-[92px] h-[92px] rounded-full bg-white/90 border-[3px] border-dashed border-[#A3AEC6] text-slate flex flex-col items-center justify-center"
    >
      <span className="font-brand font-extrabold text-[30px] leading-none">{score}</span>
      <span className="text-[10px] font-bold mt-1">Stamp at 80</span>
    </div>
  );
}

/**
 * Lettr's margin notes: the score's tips, shown next to the resume with a
 * button that jumps to the section to fix. Free users and guests see the
 * single most useful tip (same as the Score tab); Premium sees all of them.
 */
export function LettrNotes({
  data,
  fullAccess,
  onGo,
  upgradeHref = "/pricing",
}: {
  data: ResumeData;
  fullAccess: boolean;
  onGo: (sectionKey: string) => void;
  upgradeHref?: string;
}) {
  const { notes } = getLettrNotes(data);
  const shown = fullAccess ? notes.slice(0, 4) : notes.slice(0, 1);
  const hidden = notes.length - shown.length;
  // Blanks left by AI rewrites come first for everyone: they must be filled in before applying.
  const blanks = findBlanks(data);
  const total = notes.length + (blanks.length ? 1 : 0);

  return (
    <aside
      aria-label="Lettr's notes"
      className="bg-[#FFF8E6] border-2 border-dashed border-gold-deep rounded-3xl p-5 flex flex-col gap-4"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="font-extrabold">Lettr&apos;s notes</p>
        {total > 0 && (
          <span className="bg-ink text-gold text-xs font-extrabold px-2.5 py-1 rounded-full">
            {total} {total === 1 ? "tip" : "tips"}
          </span>
        )}
      </div>
      {blanks.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-[15px] font-semibold leading-snug">
            <span className="text-red-700 font-extrabold">Fill in the blanks:</span>{" "}
            {blanks.length === 1 ? "1 line still has" : `${blanks.length} lines still have`} a blank like [X] from an AI rewrite. Put in
            your real number or detail, or delete it, before you send this resume.
          </p>
          <button
            onClick={() => onGo(blanks[0].section)}
            className="btn-press self-start inline-flex items-center min-h-10 px-4 rounded-full bg-brand-blue text-white text-sm font-bold shadow-[0_3px_0_var(--brand-blue-deep)]"
          >
            Show me
          </button>
        </div>
      )}
      {notes.length === 0 ? (
        blanks.length === 0 && <p className="text-[15px] font-semibold">Nothing to fix. This resume covers the basics well.</p>
      ) : (
        shown.map((n, i) => (
          <div key={`${n.key}-${i}`} className="flex flex-col gap-2">
            <p className="text-[15px] font-semibold leading-snug">
              <span className="text-gold-text font-extrabold">{n.label}:</span> {n.tip}
            </p>
            <button
              onClick={() => onGo(n.key)}
              className="btn-press self-start inline-flex items-center min-h-10 px-4 rounded-full bg-brand-blue text-white text-sm font-bold shadow-[0_3px_0_var(--brand-blue-deep)]"
            >
              Fix {n.label.toLowerCase()}
            </button>
          </div>
        ))
      )}
      {!fullAccess && hidden > 0 && (
        <p className="text-sm text-slate">
          {hidden} more {hidden === 1 ? "tip" : "tips"} with{" "}
          <Link href={upgradeHref} className="font-bold text-brand-blue hover:underline">
            Premium
          </Link>
          .
        </p>
      )}
    </aside>
  );
}

/** Scrolls the form to a section after switching to it (ids are set on each form Section). */
export function goToSection(key: string) {
  window.setTimeout(() => {
    const el = document.getElementById(`section-${key}`);
    if (el instanceof HTMLDetailsElement) el.open = true; // e.g. the Design panel
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, 60);
}
