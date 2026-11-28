"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { EMPTY_NAUKRI, NAUKRI_CAPS, NAUKRI_TIPS, naukriScore } from "@/lib/naukri";

const FIELD = "mt-1 w-full rounded-xl border border-rule bg-white p-3 text-sm text-ink";

/** Free Naukri profile review. Runs in the browser: nothing is sent or saved. */
export function NaukriReview() {
  const [s, setS] = useState(EMPTY_NAUKRI);
  const result = useMemo(() => naukriScore(s), [s]);
  const started = Boolean(s.headline.trim() || s.summary.trim() || s.skills.trim());
  const set = (k: keyof typeof s) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setS((p) => ({ ...p, [k]: e.target.value }));

  return (
    <section className="max-w-[1100px] mx-auto w-full px-4 sm:px-8 pb-16 grid lg:grid-cols-[1.1fr_1fr] gap-8 items-start">
      <div className="bg-white border-2 border-ink rounded-[28px] shadow-[6px_6px_0_var(--ink)] p-5 sm:p-8 flex flex-col gap-4">
        <p className="text-sm text-slate">Copy each part from your Naukri profile. Everything stays in your browser.</p>
        <label className="block"><span className="text-sm font-bold">The role you want</span>
          <input value={s.targetRole} onChange={set("targetRole")} maxLength={NAUKRI_CAPS.targetRole} placeholder="Accounts Executive" className={FIELD} />
        </label>
        <label className="block"><span className="text-sm font-bold">Resume headline</span>
          <textarea value={s.headline} onChange={set("headline")} maxLength={NAUKRI_CAPS.headline} rows={2} className={FIELD} />
        </label>
        <label className="block"><span className="text-sm font-bold">Profile summary</span>
          <textarea value={s.summary} onChange={set("summary")} maxLength={NAUKRI_CAPS.summary} rows={6} className={FIELD} />
        </label>
        <label className="block"><span className="text-sm font-bold">Key skills (separate with commas)</span>
          <textarea value={s.skills} onChange={set("skills")} maxLength={NAUKRI_CAPS.skills} rows={3} className={FIELD} />
        </label>
      </div>

      <div className="flex flex-col gap-5">
        <div className="bg-white border-2 border-ink rounded-[28px] shadow-[6px_6px_0_var(--ink)] p-5 sm:p-8">
          <div className="flex items-center gap-4">
            <span role="status" aria-label="Naukri profile score" className="w-20 h-20 shrink-0 rounded-full bg-gold text-ink flex items-center justify-center font-brand font-extrabold text-3xl">
              {started ? result.score : "–"}
            </span>
            <div>
              <p className="font-brand font-extrabold text-xl">Naukri profile score</p>
              <p className="text-sm text-slate">{started ? "A guide to what to fix first, not a promise." : "Fill in the boxes to see your score."}</p>
            </div>
          </div>
          {started && (
            <ul className="mt-5 space-y-2 text-sm">
              {result.reasons.map((r) => (
                <li key={r.text} className="flex gap-2">
                  <span aria-hidden="true" className={r.ok ? "text-brand-blue font-extrabold" : "text-gold-deep font-extrabold"}>{r.ok ? "✓" : "!"}</span>
                  <span><span className="sr-only">{r.ok ? "Good: " : "Fix: "}</span>{r.text}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-xs text-slate">These checks are Lettr&apos;s own advice. Naukri doesn&apos;t publish length limits, so we don&apos;t set any.</p>
        </div>

        <div className="bg-sand rounded-2xl p-5">
          <p className="font-brand font-extrabold text-lg">From Naukri&apos;s own advice</p>
          <ul className="mt-3 list-disc pl-5 space-y-2 text-sm">{NAUKRI_TIPS.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>

        <div className="bg-white border border-rule rounded-2xl p-5">
          <p className="font-bold">Your resume matters as much as your profile.</p>
          <p className="mt-1 text-sm text-slate">Naukri recruiters open the resume you attach. Check it for free.</p>
          <Link href="/resume-checker" className="btn-press mt-3 inline-flex items-center min-h-11 px-5 rounded-full bg-brand-blue text-white text-[15px] font-bold shadow-[0_4px_0_var(--brand-blue-deep)]">
            Check my resume
          </Link>
        </div>
      </div>
    </section>
  );
}
