"use client";

import { resumeHasContent } from "@/lib/resume-content";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { ResumeData } from "@/lib/types";
import { analyzeAts, type AtsCheck, type CheckStatus } from "@/lib/ats-analyst";
import type { AnalystAdvice } from "@/lib/ai";
import { ScoreRing } from "@/components/ScoreRing";

const ICON: Record<CheckStatus, { mark: string; cls: string; label: string }> = {
  pass: { mark: "✓", cls: "bg-[#DCF3E5] text-[#1F7A45]", label: "Good" },
  warn: { mark: "!", cls: "bg-gold-soft text-ink", label: "Could be better" },
  fail: { mark: "✕", cls: "bg-red-50 text-red-700", label: "Fix this" },
};

/**
 * The ATS score analyst tab: a live score for how well the resume gets
 * through applicant tracking systems, the checks behind it, keyword match
 * for a pasted job post, and an optional AI read-out with rewrites.
 */
export function AtsPanel({
  data,
  template,
  guest = false,
  onFix,
  keywordsShown = guest ? 3 : Infinity,
  analyst,
  jobPost,
  onJobPostChange,
  onAddSkill,
}: {
  data: ResumeData;
  template: string;
  guest?: boolean;
  /** Free plan: how many missing keywords to show; the rest are blurred. */
  keywordsShown?: number;
  /** Free-plan allowance for the AI analyst, for the "1 free" note. */
  analyst?: { used: number; limit: number; period: "lifetime" | "month" };
  /** Opens the builder at a section ("experience", "design"...). */
  onFix: (section: string) => void;
  /** The job post, when the builder shares it with other tabs. Leave out to keep it here. */
  jobPost?: string;
  onJobPostChange?: (v: string) => void;
  /** Adds a missing job keyword to the skills list in one click. */
  onAddSkill?: (keyword: string) => void;
}) {
  const [ownJd, setOwnJd] = useState("");
  const controlled = jobPost !== undefined && onJobPostChange !== undefined;
  const jd = controlled ? jobPost : ownJd;
  const setJd = controlled ? onJobPostChange : setOwnJd;
  const [open, setOpen] = useState<string | null>(null);
  const [advice, setAdvice] = useState<AnalystAdvice | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; upgrade?: boolean; signup?: boolean } | null>(null);

  // A job post pasted on the homepage demo (before signing up). The signed-in
  // builder reads and clears it itself and passes it in.
  useEffect(() => {
    if (controlled) return;
    try {
      const pending = window.localStorage.getItem("lettr_pending_jd");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only storage, must run after mount
      if (pending) setOwnJd((cur) => cur || pending);
    } catch {
      // storage unavailable
    }
  }, [controlled]);

  // Pages the PDF prints to, measured on the server a moment after edits stop.
  const [pages, setPages] = useState<number | null>(null);
  const measureKey = useMemo(() => JSON.stringify({ data, template }), [data, template]);
  useEffect(() => {
    const ctrl = new AbortController();
    const t = window.setTimeout(async () => {
      try {
        const res = await fetch("/api/resumes/fit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ resume: data, template, measure: true }),
          signal: ctrl.signal,
        });
        const body = await res.json().catch(() => ({}));
        if (res.ok && typeof body.pages === "number") setPages(body.pages);
      } catch {
        // offline or cancelled: keep the last count
      }
    }, 1500);
    return () => {
      window.clearTimeout(t);
      ctrl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- measureKey stands for data + template
  }, [measureKey]);

  const blank = !resumeHasContent(data);
  const report = useMemo(() => analyzeAts(data, template, jd, pages), [data, template, jd, pages]);

  async function askAnalyst() {
    if (guest) {
      setError({ text: "The AI analyst is part of Premium.", signup: true, upgrade: true });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/ai/ats-analyst", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resume: data, template, jobPost: jd.trim().length >= 30 ? jd : undefined }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError({ text: body.error ?? "The analyst couldn't finish. Try again.", upgrade: body.upgradeRequired, signup: body.signup });
        return;
      }
      setAdvice(body.advice);
    } catch {
      setError({ text: "Couldn't reach the server. Try again." });
    } finally {
      setBusy(false);
    }
  }

  const fixButton = (c: AtsCheck) =>
    c.section ? (
      <button type="button" onClick={() => onFix(c.section!)} className="shrink-0 min-h-9 px-3 rounded-full border border-ink text-xs font-bold bg-white hover:bg-sand">
        Fix
      </button>
    ) : null;

  return (
    <div className="max-w-xl space-y-5">
      <section className="bg-white border border-rule rounded-2xl p-5">
        <div className="flex items-center gap-4">
          <ScoreRing value={report.overall} size={92} strokeWidth={9} />
          <div className="min-w-0">
            <p className="text-xs font-extrabold uppercase tracking-wide text-slate">ATS score</p>
            <p className="font-extrabold text-lg leading-snug">{report.verdict}</p>
            {report.heldBackBy && <p className="text-xs font-bold text-ink mt-1">Held back by {report.heldBackBy}.</p>}
            <p className="text-xs text-slate mt-1">Updates as you edit. {report.keywords ? "Includes keyword match for your job post." : "Paste a job post below to add keyword matching."}</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 mt-4">
          {report.categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setOpen(open === cat.id ? null : cat.id)}
              aria-expanded={open === cat.id}
              className={`flex flex-col justify-between text-left rounded-2xl px-3 py-2.5 border-2 ${open === cat.id ? "border-ink" : "border-rule"} hover:border-ink`}
            >
              <span className="flex items-start justify-between gap-2 text-sm font-bold leading-snug">
                <span className="min-w-0">{cat.label}</span>
                <span className="shrink-0 whitespace-nowrap">
                  {Math.round((cat.score * cat.weight) / 100)}
                  <span className="text-slate font-semibold">/{cat.weight}</span>
                </span>
              </span>
              <span className="block h-1.5 bg-sand rounded-full mt-1.5 overflow-hidden">
                <span
                  className={`block h-full rounded-full ${cat.score >= 80 ? "bg-[#1F9D55]" : cat.score >= 55 ? "bg-gold-deep" : "bg-red-500"}`}
                  style={{ width: `${cat.score}%` }}
                />
              </span>
            </button>
          ))}
        </div>
        <p className="text-xs text-slate mt-2">
          Points per part add up to 100{report.heldBackBy ? ", then serious problems cap the total" : ""}. Tap a part to see its checks.
        </p>
        {open && (
          <ul className="mt-4 space-y-3">
            {report.categories
              .find((c) => c.id === open)!
              .checks.map((c) => (
                <CheckRow key={c.id} c={c} fix={fixButton(c)} />
              ))}
          </ul>
        )}
      </section>

      {report.topFixes.length > 0 && (
        <section className="bg-white border border-rule rounded-2xl p-5">
          <h2 className="font-extrabold mb-3">Fix these first</h2>
          <ul className="space-y-3">
            {report.topFixes.map((c) => (
              <CheckRow key={c.id} c={c} fix={fixButton(c)} />
            ))}
          </ul>
        </section>
      )}

      <section className="bg-white border border-rule rounded-2xl p-5">
        <h2 className="font-extrabold">Match it to a job</h2>
        <p className="text-sm text-slate mt-1 mb-2">Paste the job post. Lettr checks the key terms the company&apos;s system will look for.</p>
        <textarea
          value={jd}
          onChange={(e) => setJd(e.target.value)}
          rows={6}
          aria-label="Job post"
          placeholder="Paste the full job posting here…"
          className="w-full border border-rule rounded-xl px-3 py-2.5 text-[15px] bg-white focus:outline-none focus:border-brand-blue"
        />
        {report.keywords && (
          <div className="mt-4">
            <p className="text-sm font-bold">
              {report.keywords.matchedKeywords.length} of {report.keywords.totalKeywords} key terms found ({report.keywords.score}%)
            </p>
            {report.keywords.missingKeywords.length > 0 && (
              <>
                <p className="text-xs text-slate mt-2 mb-1.5">
                  Missing. Add the ones that are true for you{onAddSkill ? " (tap to add to your skills)" : " to your skills, summary or bullets"}:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {report.keywords.missingKeywords.slice(0, keywordsShown).map((k) =>
                    onAddSkill ? (
                      <button
                        key={k}
                        type="button"
                        onClick={() => onAddSkill(k)}
                        aria-label={`Add ${k} to skills`}
                        className="text-xs font-bold bg-red-50 text-red-700 px-2 py-1 rounded-xl min-h-8 hover:bg-red-100"
                      >
                        + {k}
                      </button>
                    ) : (
                      <span key={k} className="text-xs font-bold bg-red-50 text-red-700 px-2 py-1 rounded-xl">
                        {k}
                      </span>
                    ),
                  )}
                  {/* Hidden ones are drawn as blurred blanks: the words themselves never reach the page. */}
                  {report.keywords.missingKeywords.slice(keywordsShown).map((k, i) => (
                    <span
                      key={`hidden-${i}`}
                      aria-hidden="true"
                      className="text-xs font-bold bg-red-50 text-red-700/70 px-2 py-1 rounded-xl blur-[3px] select-none"
                    >
                      {"x".repeat(Math.min(Math.max(k.length, 4), 14))}
                    </span>
                  ))}
                </div>
                {report.keywords.missingKeywords.length > keywordsShown && (
                  <p className="text-xs mt-2">
                    <strong>{report.keywords.missingKeywords.length - keywordsShown} more missing keywords</strong> are hidden on the
                    free plan.{" "}
                    <Link href={guest ? "/signup?continue=builder" : "/pricing"} className="font-bold text-brand-blue underline">
                      {guest ? "Create a free account" : "See them all with Premium"}
                    </Link>
                  </p>
                )}
              </>
            )}
            {report.keywords.matchedKeywords.length > 0 && (
              <>
                <p className="text-xs text-slate mt-3 mb-1.5">Found:</p>
                <div className="flex flex-wrap gap-1.5">
                  {report.keywords.matchedKeywords.map((k) => (
                    <span key={k} className="text-xs font-bold bg-brand-blue-soft text-brand-blue px-2 py-1 rounded-xl">
                      {k}
                    </span>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </section>

      <section className="bg-gold-soft rounded-2xl p-5">
        <h2 className="font-extrabold">✦ Ask the ATS analyst</h2>
        <p className="text-sm text-slate mt-1">
          Get a plain-English read of your score and rewrites of your own bullets that would rank better.{" "}
          {analystNote(analyst, guest)}
        </p>
        <button
          type="button"
          onClick={askAnalyst}
          disabled={busy || blank}
          className="mt-3 inline-flex items-center min-h-11 px-5 rounded-full bg-ink text-white font-bold disabled:opacity-60"
        >
          {busy ? "Analysing…" : advice ? "Ask again" : "Ask the analyst"}
        </button>
        {blank && <p className="text-xs font-bold text-slate mt-2">Add your details first, so the analyst has something to read.</p>}
        {error && (
          <p className="text-sm text-red-700 mt-3">
            {error.text}{" "}
            {error.signup && (
              <Link href="/signup?continue=builder" className="font-bold underline">
                Create an account
              </Link>
            )}
            {error.signup && error.upgrade && " · "}
            {error.upgrade && (
              <Link href="/pricing" className="font-bold underline">
                See Premium
              </Link>
            )}
          </p>
        )}
        {advice && (
          <div className="mt-4 space-y-3" aria-live="polite">
            <p className="leading-relaxed">{advice.summary}</p>
            {advice.fixes.map((f, i) => (
              <div key={i} className="bg-white rounded-2xl p-4">
                <p className="font-bold">
                  {i + 1}. {f.title}
                </p>
                <p className="text-sm text-slate mt-1">{f.why}</p>
                {f.example && <p className="text-sm mt-2 border-l-4 border-gold-deep pl-3">{f.example}</p>}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function CheckRow({ c, fix }: { c: AtsCheck; fix: React.ReactNode }) {
  const i = ICON[c.status];
  return (
    <li className="flex items-start gap-3">
      <span aria-label={i.label} className={`w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-sm font-extrabold ${i.cls}`}>
        {i.mark}
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-bold leading-snug">{c.label}</p>
        {c.detail && <p className="text-sm text-slate">{c.detail}</p>}
      </div>
      {c.status !== "pass" && fix}
    </li>
  );
}

function analystNote(a: { used: number; limit: number; period: "lifetime" | "month" } | undefined, guest: boolean): string {
  if (guest) return "Part of Premium.";
  if (!a || !Number.isFinite(a.limit)) return "";
  if (a.limit === 0) return "Part of Premium. Your ATS score above stays free.";
  if (a.period === "month") return `Your plan includes ${a.limit} a month.`;
  return a.used >= a.limit ? "You've used your free review." : `You have ${a.limit - a.used} free review${a.limit - a.used === 1 ? "" : "s"}.`;
}
