"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { trackLandingCta } from "@/lib/analytics";

/** The two buttons in the checker hero (they sit on the navy card): check a file now, or start a resume from scratch. */
export function HeroCtas() {
  return (
    <>
      <a
        href="#checker"
        onClick={() => trackLandingCta("hero_check")}
        className="inline-flex items-center justify-center min-h-12 px-7 rounded-full bg-gold text-ink font-bold"
      >
        Check my resume
      </a>
      <Link
        href="/signup"
        onClick={() => trackLandingCta("hero_build")}
        className="inline-flex items-center justify-center min-h-12 px-6 rounded-full border border-white/40 text-white font-bold hover:bg-white hover:text-ink transition-colors"
      >
        No file? Build one free
      </Link>
    </>
  );
}

/** For visitors with no resume file on hand (common on a phone): a way in that doesn't need one. */
export function NoFileStrip() {
  const { status } = useSession();
  if (status === "authenticated") return null;
  return (
    <div className="mt-6 bg-brand-blue-soft rounded-3xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
      <div className="max-w-xl">
        <p className="font-brand font-extrabold text-xl leading-tight">Don&apos;t have a resume file handy?</p>
        <p className="mt-1 text-[15px] text-slate leading-snug">
          Create a free account and build one in the editor. It scores itself as you type. No card needed.
        </p>
      </div>
      <Link
        href="/signup"
        onClick={() => trackLandingCta("nofile_build")}
        className="inline-flex items-center min-h-12 px-6 rounded-full bg-brand-blue text-white font-bold"
      >
        Sign up free
      </Link>
    </div>
  );
}

/** A slim bar pinned to the bottom of phone screens for signed-out visitors. */
export function StickySignup() {
  const { status } = useSession();
  if (status !== "unauthenticated") return null;
  return (
    <>
    <div aria-hidden="true" className="sm:hidden h-20" />
    <div className="sm:hidden fixed inset-x-0 bottom-0 z-40 bg-white border-t border-rule px-4 py-3 flex items-center justify-between gap-3 pb-[max(12px,env(safe-area-inset-bottom))]">
      <p className="text-sm font-bold leading-tight">Free account: build your resume and see its ATS score</p>
      <Link
        href="/signup"
        onClick={() => trackLandingCta("sticky_signup")}
        className="shrink-0 inline-flex items-center min-h-11 px-5 rounded-full bg-brand-blue text-white text-sm font-bold"
      >
        Sign up
      </Link>
    </div>
    </>
  );
}
