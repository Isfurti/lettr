"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import type { YourMatch as Match } from "@/lib/job-match";
import { jobContinue } from "@/lib/after-sign-in";
import { MIN_SKILLS_TO_COMPARE } from "@/lib/job-match-rules";

/**
 * The "Your match" card on a job page. The page itself is built once and kept for an hour, so it cannot know who is
 * looking: the card asks for the signed-in member's match after the page loads. A visitor gets an invitation to sign in
 * (only when the job names enough skills for there to be a match to show); a member with no skills on their profile
 * and a job that names too few skills see nothing.
 */
export function YourMatch({ slug, skillCount }: { slug: string; skillCount: number }) {
  const { status } = useSession();
  const [match, setMatch] = useState<Match | null>(null);
  const [asked, setAsked] = useState(false);
  const comparable = skillCount >= MIN_SKILLS_TO_COMPARE;

  useEffect(() => {
    if (status !== "authenticated" || !comparable) return;
    let cancelled = false;
    fetch(`/api/jobs/${encodeURIComponent(slug)}/match`)
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => {
        if (!cancelled && b?.match) setMatch(b.match as Match);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setAsked(true);
      });
    return () => {
      cancelled = true;
    };
  }, [slug, status, comparable]);

  // Room is kept while the browser finds out who is looking (and, for a member, fetches the match), so "Similar jobs" below does not jump.
  if (comparable && (status === "loading" || (status === "authenticated" && !asked))) {
    return <div className="min-h-[124px]" aria-hidden="true" />;
  }

  if (status === "unauthenticated" && comparable) {
    const cont = jobContinue(slug, "match");
    const q = cont ? `?continue=${encodeURIComponent(cont)}` : "";
    return (
      <section aria-labelledby="your-match-h" className="rounded-xl border border-rule bg-white p-4">
        <h2 id="your-match-h" className="font-brand text-lg font-extrabold">
          Your match
        </h2>
        <p id="your-match-text" className="mt-1 text-sm text-slate">
          Sign in to see how many of this job&apos;s skills you have.
        </p>
        <Link
          href={`/login${q}`}
          aria-describedby="your-match-text"
          className="mt-3 inline-flex min-h-11 items-center rounded-full border border-ink px-5 text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue"
        >
          Sign in
        </Link>
      </section>
    );
  }
  if (!match) return null;
  return (
    <section aria-labelledby="your-match-h" className="rounded-xl border border-rule bg-white p-4">
      <h2 id="your-match-h" className="font-brand text-lg font-extrabold">
        Your match
      </h2>
      <p className="mt-1 text-sm font-bold">
        {match.have} of {match.of} skills
      </p>
      <ul className="mt-3 flex flex-wrap gap-2">
        {match.skills.map((s) => (
          <li
            key={s.name}
            className={`rounded-full px-3 py-1 text-sm font-bold ${s.have ? "bg-brand-blue-soft text-brand-blue" : "border border-rule text-slate"}`}
          >
            <span aria-hidden="true">{s.have ? "✓ " : "– "}</span>
            {s.name}
            <span className="sr-only">{s.have ? ", in your resume" : ", missing from your resume"}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-slate">Compared with the skills on your resume.</p>
    </section>
  );
}
