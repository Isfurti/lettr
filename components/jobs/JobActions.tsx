"use client";

import { useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { OAuthButtons } from "@/components/OAuthButtons";
import { afterSignIn, jobContinue, type JobAction } from "@/lib/after-sign-in";

const PROMPT: Record<JobAction, string> = {
  save: "Sign up to save this job",
  tailor: "Sign up to tailor your resume to this job",
  alert: "Sign up to create a job alert",
};

/**
 * What a signed-out visitor sees after clicking Save, Tailor or Create alert: the action named, then email,
 * Google or LinkedIn. Every link carries job:<slug>:<action>, which afterSignIn turns back into this job.
 */
export function GatePrompt({ slug, action }: { slug: string; action: JobAction }) {
  const cont = jobContinue(slug, action);
  if (!cont) return null;
  const q = encodeURIComponent(cont);
  return (
    <div role="dialog" aria-label={PROMPT[action]} className="mt-4 rounded-xl border border-rule bg-white p-5">
      <p className="font-brand text-lg font-extrabold">{PROMPT[action]}</p>
      <p className="mt-1 text-slate">It is free, and you come straight back to this job.</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Link href={`/signup?continue=${q}`} className="btn-press rounded-lg bg-gold px-5 py-2.5 font-extrabold text-ink shadow-[0_3px_0_var(--gold-deep)]">
          Sign up with email
        </Link>
        <Link href={`/login?continue=${q}`} className="font-bold text-brand-blue underline">
          I already have an account
        </Link>
      </div>
      <OAuthButtons callbackUrl={afterSignIn(cont)} />
    </div>
  );
}

const BUTTONS: { action: JobAction; label: string }[] = [
  { action: "save", label: "Save job" },
  { action: "tailor", label: "Tailor my resume" },
];

/**
 * Save and Tailor on a job page. The page itself is cached for everyone, so this decides in the browser who is
 * looking. Signed-out visitors get the gate; for members the buttons arrive with the save and tailor tasks.
 */
export function JobActions({ slug }: { slug: string }) {
  const { status } = useSession();
  const [asked, setAsked] = useState<JobAction | null>(null);
  if (status !== "unauthenticated") return null;
  return (
    <div>
      <div className="flex flex-wrap gap-3">
        {BUTTONS.map((b) => (
          <button
            key={b.action}
            type="button"
            onClick={() => setAsked(b.action)}
            className="rounded-lg border border-rule bg-white px-5 py-3 font-extrabold hover:border-ink"
          >
            {b.label}
          </button>
        ))}
      </div>
      {asked && <GatePrompt slug={slug} action={asked} />}
    </div>
  );
}
