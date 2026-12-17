"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bookmark, X } from "lucide-react";
import type { FeedJob } from "@/lib/job-feed";

const btn =
  "inline-flex items-center gap-1.5 rounded-full px-3.5 min-h-11 md:min-h-9 text-[13px] font-bold border transition-colors";

/** The letter tile that stands in for a company logo: Lettr never copies a company's logo. */
export function LetterTile({ name }: { name: string }) {
  return (
    <div
      aria-hidden="true"
      className="w-10 h-10 shrink-0 rounded-[9px] bg-ink text-gold flex items-center justify-center font-bold text-[13px]"
    >
      {(name.trim()[0] ?? "L").toUpperCase()}
    </div>
  );
}

/**
 * The member's feed rows, as in the design: title, then "Company · place · mode · salary", then how long ago and where it
 * came from, the "4 of 5 skills" pill, and the buttons. Save adds the job to the tracker; Hide removes the job from
 * every feed for good. Apply (or View) goes to the source, never through Lettr; Tailor my resume opens the tailor page.
 */
export function FeedRows({
  jobs,
  kind,
  phoneRows = 5,
}: {
  jobs: FeedJob[];
  /** "suggested" rows leave the list when saved (a saved job is in the tracker); other rows stay and show Saved. */
  kind: "suggested" | "new";
  /** How many rows show on a phone; the rest appear from the tablet width up. */
  phoneRows?: number;
}) {
  const router = useRouter();
  const [notice, setNotice] = useState("");
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{
    text: string;
    upgrade: boolean;
  } | null>(null);

  async function act(slug: string, action: "save" | "dismiss") {
    setBusy(slug);
    setMessage(null);
    setNotice("");
    try {
      const res = await fetch(
        `/api/jobs/${encodeURIComponent(slug)}/${action}`,
        { method: "POST" },
      );
      const body = await res.json().catch(() => ({}));
      if (res.ok || (action === "dismiss" && res.status === 404)) {
        if (action === "dismiss" || kind === "suggested")
          setGone((g) => new Set(g).add(slug));
        else setSaved((s) => new Set(s).add(slug));
        setNotice(
          action === "save"
            ? "Saved to your tracker."
            : "Hidden. It will not come back.",
        );
        // The counts on the left card come from the server, so ask for them again.
        router.refresh();
      } else {
        setMessage({
          text: body.error ?? "Something went wrong. Try again.",
          upgrade: Boolean(body.upgradeRequired),
        });
      }
    } catch {
      setMessage({
        text: "Couldn't reach the server. Try again.",
        upgrade: false,
      });
    }
    setBusy(null);
  }

  const shown = jobs.filter((j) => !gone.has(j.slug));
  if (shown.length === 0) return null;

  return (
    <>
      <ul>
        {shown.map((j, i) => {
          // "Remote" in the place and as the mode is one fact, not two.
          const modeIsInPlace =
            j.mode !== "" && j.place.toLowerCase().includes(j.mode.toLowerCase());
          const facts = [
            j.companyName,
            j.place,
            modeIsInPlace ? "" : j.mode,
            j.salary,
          ].filter(Boolean);
          return (
            <li
              key={j.slug}
              className={`${i >= phoneRows ? "hidden md:flex" : "flex"} gap-3 py-3.5 ${i > 0 ? "border-t border-[#f0ebdd]" : ""}`}
            >
              <LetterTile name={j.companyName} />
              <div className="flex-1 min-w-0">
                <div className="flex justify-between gap-2">
                  <h3 className="font-brand font-bold text-base leading-tight">
                    <Link
                      href={`/jobs/${j.slug}`}
                      className="hover:text-brand-blue break-words"
                    >
                      {j.title}
                    </Link>
                  </h3>
                  <button
                    type="button"
                    aria-label={`Hide ${j.title}`}
                    title="Hide: it never comes back"
                    disabled={busy === j.slug}
                    onClick={() => act(j.slug, "dismiss")}
                    className="-mt-1.5 shrink-0 w-11 h-11 md:w-9 md:h-9 rounded-full border border-[#c9c2b0] flex items-center justify-center hover:bg-sand disabled:opacity-60"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
                <p className="text-[13px] mt-0.5 break-words">
                  {facts.join(" · ")}
                </p>
                <p className="mt-1 text-xs text-ink-soft flex flex-wrap items-center gap-x-1.5 gap-y-1">
                  <span>{j.postedShort}</span>
                  <span aria-hidden="true">·</span>
                  {j.sourceText.startsWith("via ") ? (
                    <span>
                      via{" "}
                      <a
                        href={j.sourceHref}
                        target="_blank"
                        rel="nofollow noopener noreferrer"
                        className="underline"
                      >
                        {j.sourceLabel}
                      </a>
                    </span>
                  ) : (
                    <span>{j.sourceText}</span>
                  )}
                  {j.skillMatch && (
                    <span className="ml-1 text-[11px] font-bold rounded-lg px-2 py-0.5 bg-brand-blue-soft text-brand-blue">
                      {j.skillMatch.have} of {j.skillMatch.of} skills
                    </span>
                  )}
                </p>
                {j.matchedTerms && j.matchedTerms.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-ink-soft">
                      Matches your resume:
                    </span>
                    {j.matchedTerms.map((t) => (
                      <span
                        key={t}
                        className="text-[11px] font-bold rounded-lg px-2 py-1 bg-brand-blue-soft text-brand-blue"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                )}
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <a
                    href={j.applyUrl}
                    target="_blank"
                    rel="nofollow noopener noreferrer"
                    aria-label={`${j.applyLabel} ${j.title} on ${j.sourceLabel}`}
                    className={`${btn} bg-ink text-cream border-ink`}
                  >
                    {j.applyLabel}
                  </a>
                  <Link
                    href={`/jobs/${j.slug}/tailor`}
                    className={`${btn} border-ink`}
                  >
                    Tailor my resume
                  </Link>
                  <button
                    type="button"
                    disabled={busy === j.slug || saved.has(j.slug)}
                    onClick={() => act(j.slug, "save")}
                    className={`${btn} border-[#c9c2b0] disabled:opacity-60`}
                  >
                    <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                    {saved.has(j.slug) ? "Saved" : "Save"}
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <p role="status" className="sr-only">
        {notice}
      </p>
      {message && (
        <p role="alert" className="pb-3 text-sm text-ink-soft">
          {message.text}{" "}
          {message.upgrade && (
            <Link
              href="/pricing"
              className="font-bold text-brand-blue underline"
            >
              See plans
            </Link>
          )}
        </p>
      )}
    </>
  );
}
