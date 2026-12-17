"use client";

import { useState } from "react";
import Link from "next/link";
import type { SuggestedJob } from "@/lib/matching";

/**
 * The tracker's Suggested column: jobs picked from the member's resume each morning. Save adds one to the
 * tracker; Dismiss removes it for good. Nothing here ever adds a skill the resume does not list.
 */
export function SuggestedJobs({ initial, hasProfile, suggestedOff = false, onSaved, onRemoved }: { initial: SuggestedJob[]; hasProfile: boolean; suggestedOff?: boolean; onSaved: () => void; onRemoved?: (slug: string) => void }) {
  const [jobs, setJobs] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; upgrade: boolean } | null>(null);

  async function act(slug: string, action: "save" | "dismiss") {
    setBusy(slug);
    setMessage(null);
    try {
      const res = await fetch(`/api/jobs/${encodeURIComponent(slug)}/${action}`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (res.ok || (action === "dismiss" && res.status === 404)) {
        setJobs((list) => list.filter((j) => j.slug !== slug));
        onRemoved?.(slug);
        if (action === "save") onSaved();
      } else {
        setMessage({ text: body.error ?? "Something went wrong. Try again.", upgrade: Boolean(body.upgradeRequired) });
      }
    } catch {
      setMessage({ text: "Couldn't reach the server. Try again.", upgrade: false });
    }
    setBusy(null);
  }

  return (
    <section aria-labelledby="suggested-h" className="mb-4 rounded-2xl border border-rule bg-white px-4 py-3">
      <h2 id="suggested-h" className="font-bold text-[15px]">
        Suggested for you <span className="text-ink-soft font-medium">{jobs.length}</span>
      </h2>
      {suggestedOff ? (
        <p className="pt-1 text-ink-soft">
          Suggested jobs are off because you deleted your job data.{" "}
          <Link href="/dashboard/profile" className="font-bold text-brand-blue underline">
            Turn them on in Your profile
          </Link>
          .
        </p>
      ) : !hasProfile ? (
        <p className="pt-1 text-ink-soft">Add a resume and Lettr will suggest jobs that match it every morning.</p>
      ) : jobs.length === 0 ? (
        <p className="pt-1 text-ink-soft">No suggestions right now. New ones arrive each morning, based on the skills on your resume.</p>
      ) : (
        <ul>
          {jobs.map((j, i) => (
            <li key={j.slug} className={`flex gap-3 py-3 ${i === 0 ? "" : "border-t border-rule"}`}>
              <span aria-hidden="true" className="w-9 h-9 rounded-lg bg-ink text-gold flex items-center justify-center font-bold text-xs shrink-0">
                {j.companyName.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?"}
              </span>
              <div className="min-w-0 flex-1">
              <Link href={`/jobs/${j.slug}`} className="font-bold leading-tight hover:text-brand-blue break-words">
                {j.title}
              </Link>
              <p className="text-sm text-ink-soft break-words">
                {j.companyName}
                {j.locationText ? ` · ${j.locationText}` : ""}
              </p>
              {j.matchedTerms.length > 0 && (
                <p className="mt-1 text-xs text-ink-soft break-words">
                  <span className="font-bold">Matches: </span>
                  {j.matchedTerms.join(", ")}
                </p>
              )}
              <div className="mt-1 flex items-center gap-3">
                <button type="button" disabled={busy === j.slug} onClick={() => act(j.slug, "save")} className="text-sm font-bold text-brand-blue hover:underline min-h-9 disabled:opacity-60">
                  Save
                </button>
                <button type="button" disabled={busy === j.slug} onClick={() => act(j.slug, "dismiss")} className="text-sm font-bold text-slate hover:underline min-h-9 disabled:opacity-60">
                  Dismiss
                </button>
              </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {message && (
        <p role="alert" className="mt-2 px-1.5 text-sm text-slate">
          {message.text}{" "}
          {message.upgrade && (
            <Link href="/pricing" className="font-bold text-brand-blue underline">
              See plans
            </Link>
          )}
        </p>
      )}
    </section>
  );
}
