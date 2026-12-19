"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { Bookmark } from "lucide-react";
import { jobContinue } from "@/lib/after-sign-in";
import type { FeedJob } from "@/lib/job-feed";
import { LetterTile } from "@/components/home/FeedRows";

export type PublicSegment = {
  id: string;
  label: string;
  href: string;
  jobs: FeedJob[];
};

/**
 * The jobs band on the public home page. Every tab's list is rendered by the server, so search engines and visitors
 * get real links in all of them; the tabs only choose which list is visible (arrow keys move between tabs). Save
 * sends a signed-out visitor to sign up first and back to the same job; a member goes to the job page, which asks
 * once before saving.
 */
export function PublicJobFeed({ segments }: { segments: PublicSegment[] }) {
  const [active, setActive] = useState(segments[0]?.id);
  const tabs = useRef<Record<string, HTMLButtonElement | null>>({});
  const { status } = useSession();
  const signedIn = status === "authenticated";
  if (segments.length === 0) return null;
  const current = segments.find((s) => s.id === active) ?? segments[0];

  function move(e: React.KeyboardEvent, i: number) {
    const last = segments.length - 1;
    const to =
      e.key === "ArrowRight"
        ? (i + 1) % segments.length
        : e.key === "ArrowLeft"
          ? (i + last) % segments.length
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? last
              : null;
    if (to === null) return;
    e.preventDefault();
    setActive(segments[to].id);
    tabs.current[segments[to].id]?.focus();
  }

  return (
    <div>
      <div
        role="tablist"
        aria-label="Jobs by place"
        className="flex flex-wrap gap-2 mb-4"
      >
        {segments.map((s, i) => (
          <button
            key={s.id}
            ref={(el) => {
              tabs.current[s.id] = el;
            }}
            id={`feed-tab-${s.id}`}
            type="button"
            role="tab"
            aria-selected={s.id === current.id}
            aria-controls={`feed-panel-${s.id}`}
            tabIndex={s.id === current.id ? 0 : -1}
            onClick={() => setActive(s.id)}
            onKeyDown={(e) => move(e, i)}
            className={`text-xs font-bold rounded-full border px-3.5 min-h-11 md:min-h-9 ${
              s.id === current.id
                ? "bg-ink text-cream border-ink"
                : "bg-white border-[#c9c2b0]"
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>
      {segments.map((seg) => (
        <ul
          key={seg.id}
          id={`feed-panel-${seg.id}`}
          role="tabpanel"
          aria-labelledby={`feed-tab-${seg.id}`}
          hidden={seg.id !== current.id}
          className="grid gap-3 md:grid-cols-2 lg:grid-cols-3"
        >
          {seg.jobs.map((j) => {
            const cont = jobContinue(j.slug, "save");
            const saveHref = signedIn
              ? `/jobs/${j.slug}?action=save`
              : cont
                ? `/signup?continue=${encodeURIComponent(cont)}`
                : `/jobs/${j.slug}`;
            return (
              <li
                key={j.slug}
                className="bg-white border border-rule rounded-2xl p-4 flex gap-3"
              >
                <LetterTile name={j.companyName} />
                <div className="min-w-0">
                  <h3 className="font-brand font-bold text-base leading-tight">
                    <Link
                      href={`/jobs/${j.slug}`}
                      className="hover:text-brand-blue break-words"
                    >
                      {j.title}
                    </Link>
                  </h3>
                  <p className="text-[13px] mt-0.5 break-words">
                    {j.companyName}
                    {j.place ? ` · ${j.place}` : ""}
                  </p>
                  <p className="text-xs text-ink-soft mt-1 mb-2.5">
                    {j.posted} · via{" "}
                    <a
                      href={j.sourceHref}
                      target="_blank"
                      rel="nofollow noopener noreferrer"
                      className="underline"
                    >
                      {j.sourceLabel}
                    </a>
                  </p>
                  <div className="flex gap-2">
                    <Link
                      href={`/jobs/${j.slug}`}
                      className="inline-flex items-center rounded-full border border-ink px-3 min-h-11 md:min-h-9 text-xs font-bold"
                    >
                      View job
                    </Link>
                    <Link
                      href={saveHref}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#c9c2b0] px-3 min-h-11 md:min-h-9 text-xs font-bold"
                    >
                      <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                      Save
                    </Link>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ))}
      <p className="mt-4 text-xs text-ink-soft">
        Every job shows where it came from and links to the source.{" "}
        <Link href={current.href} className="font-bold underline text-ink">
          See all {current.label} jobs
        </Link>
      </p>
    </div>
  );
}
