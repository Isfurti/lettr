"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { TemplateThumbnail } from "@/components/TemplateThumbnail";
import { BRIEF_MAX, checkBrief } from "@/lib/example-generator";
import type { ResumeData } from "@/lib/types";

const TRIES = ["Business Analyst, 12 years, healthcare, Denver", "Staff nurse, 5 years, London", "BCom fresher, accounts, Meerut"];

type Made = { resume: ResumeData; template: string; brief: string };

/** "Generate an example": a complete made-up resume from one line. Always labelled as made up. */
export function ExampleGenerator() {
  const [brief, setBrief] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; signup?: boolean; premium?: boolean } | null>(null);
  const [made, setMade] = useState<Made | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  async function go(text: string) {
    const c = checkBrief(text);
    if (!c.ok) return setError({ text: c.error });
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/ai/example", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brief: c.brief }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.resume) {
        setError({
          text: json.error ?? "Couldn't build an example right now. Try again in a moment.",
          signup: Boolean(json.signup),
          premium: Boolean(json.signup || json.upgradeRequired),
        });
      } else {
        setMade({ resume: json.resume, template: json.template, brief: c.brief });
        setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 50);
      }
    } catch {
      setError({ text: "Couldn't reach the server. Check your connection and try again." });
    }
    setBusy(false);
  }

  return (
    <section aria-labelledby="gen-h" className="bg-white border border-rule rounded-2xl p-5 sm:p-8 mb-12">
      <h2 id="gen-h" className="font-brand font-extrabold text-2xl">Don&apos;t see your job? Generate an example.</h2>
      <p className="mt-2 text-slate">Describe the job in one line. AI writes a complete sample resume for a made-up person. Part of Premium.</p>
      <form
        className="mt-5 flex flex-col sm:flex-row gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void go(brief);
        }}
      >
        <input
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
          maxLength={BRIEF_MAX}
          placeholder="Business Analyst, 12 years, healthcare, Denver"
          aria-label="Describe the job"
          className="field-input flex-1"
        />
        <button
          type="submit"
          disabled={busy}
          aria-busy={busy}
          className="min-h-11 px-6 rounded-full bg-brand-blue text-white text-[15px] font-bold disabled:opacity-60 whitespace-nowrap"
        >
          {busy ? "Writing…" : "Generate example"}
        </button>
      </form>
      <div className="mt-3 flex flex-wrap gap-2">
        {TRIES.map((t) => (
          <button
            key={t}
            type="button"
            disabled={busy}
            onClick={() => {
              setBrief(t);
              void go(t);
            }}
            className="text-sm font-bold px-3 py-1.5 rounded-full border border-rule hover:border-ink bg-white"
          >
            {t}
          </button>
        ))}
      </div>
      <div aria-live="polite">
        {error && (
          <p role="alert" className="mt-4 bg-red-50 text-red-700 font-bold rounded-2xl px-5 py-3">
            {error.text}{" "}
            {error.signup && (
              <Link href="/login" className="underline">
                Sign in
              </Link>
            )}
            {error.signup && error.premium && " · "}
            {error.premium && (
              <Link href="/pricing" className="underline">
                See Premium
              </Link>
            )}
          </p>
        )}
      </div>

      {made && (
        <div ref={resultRef} className="mt-8 grid md:grid-cols-[minmax(0,320px)_1fr] gap-6 items-start scroll-mt-6">
          <div className="bg-white rounded-2xl border border-rule p-3 shadow-[0_10px_24px_rgba(4,22,50,0.08)]">
            <div className="aspect-[1/1.25] rounded-md overflow-hidden">
              <TemplateThumbnail id={made.template} data={made.resume} renderWidth={560} />
            </div>
          </div>
          <div>
            <p className="inline-block bg-gold-soft text-ink text-sm font-bold px-3.5 py-1.5 rounded-full">
              Sample only. The person, employers and numbers are made up.
            </p>
            <p className="mt-3 font-brand font-extrabold text-xl">{made.brief}</p>
            <p className="mt-2 text-slate leading-relaxed">
              Use it to see how a strong resume reads: what goes first, how bullets start, how long it runs. Then write yours with your own
              real details and numbers.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link
                href={`/builder/new?template=${made.template}`}
                className="inline-flex items-center min-h-11 px-5 rounded-full bg-brand-blue text-white text-[15px] font-bold"
              >
                Build my own in this template
              </Link>
              <button
                type="button"
                onClick={() => void go(made.brief)}
                disabled={busy}
                className="inline-flex items-center min-h-11 px-5 rounded-full bg-white border border-ink text-ink text-[15px] font-bold disabled:opacity-60"
              >
                {busy ? "Writing…" : "Try another version"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
