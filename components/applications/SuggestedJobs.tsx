"use client";

import { useState } from "react";
import Link from "next/link";
import type { SuggestedJob } from "@/lib/matching";

/**
 * The tracker's Suggested column: jobs picked from the member's resume each morning. Save adds one to the
 * tracker; Dismiss removes it for good. Nothing here ever adds a skill the resume does not list.
 */
export function SuggestedJobs({ initial, hasProfile, suggestedOff = false, onSaved }: { initial: SuggestedJob[]; hasProfile: boolean; suggestedOff?: boolean; onSaved: () => void }) {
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
    <section aria-labelledby="suggested-h" className="mb-6 rounded-2xl bg-sand/60 p-3">
      <h2 id="suggested-h" className="px-1.5 pb-2 font-extrabold text-sm flex justify-between">
        Suggested for you <span className="text-slate">{jobs.length}</span>
      </h2>
      {suggestedOff ? (
        <p className="px-1.5 pb-1 text-slate">
          Suggested jobs are off because you deleted your job data.{" "}
          <Link href="/dashboard/profile" className="font-bold text-brand-blue underline">
            Turn them on in Your profile
          </Link>
          .
        </p>
      ) : !hasProfile ? (
        <p className="px-1.5 pb-1 text-slate">Add a resume and Lettr will suggest jobs that match it every morning.</p>
      ) : jobs.length === 0 ? (
        <p className="px-1.5 pb-1 text-slate">No suggestions right now. New ones arrive each morning, based on the skills on your resume.</p>
      ) : (
        <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
          {jobs.map((j) => (
            <li key={j.slug} className="rounded-2xl border-2 border-rule bg-white p-4">
              <Link href={`/jobs/${j.slug}`} className="font-extrabold leading-tight hover:text-brand-blue break-words">
                {j.title}
              </Link>
              <p className="text-sm text-slate break-words">
                {j.companyName}
                {j.locationText ? ` · ${j.locationText}` : ""}
              </p>
              {j.matchedTerms.length > 0 && (
                <p className="mt-2 text-xs text-slate break-words">
                  <span className="font-bold">Matches: </span>
                  {j.matchedTerms.join(", ")}
                </p>
              )}
              <div className="mt-3 flex items-center gap-3">
                <button type="button" disabled={busy === j.slug} onClick={() => act(j.slug, "save")} className="text-sm font-bold text-brand-blue hover:underline min-h-9 disabled:opacity-60">
                  Save
                </button>
                <button type="button" disabled={busy === j.slug} onClick={() => act(j.slug, "dismiss")} className="text-sm font-bold text-slate hover:underline min-h-9 disabled:opacity-60">
                  Dismiss
                </button>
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
