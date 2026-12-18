"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { jobContinue } from "@/lib/after-sign-in";
import {
  promptCopy,
  PROMPT_RETURN_NOTE,
  type PromptAction,
} from "@/lib/sign-in-prompt";

/**
 * The sign-in prompt a visitor gets after tapping Save, Apply or Hide on a job. "Join free" and "Sign in" both carry
 * job:<slug>:<action>, which afterSignIn turns back into this job and the same step. "Not now", Escape and a tap outside close it,
 * and the keyboard goes back to the button that opened it.
 */
export function SignInPrompt({
  action,
  slug,
  title,
  company,
  returnTo,
  onClose,
}: {
  action: PromptAction;
  slug: string;
  title: string;
  company: string;
  /** The button that opened the prompt; the keyboard goes back to it on close (a mouse click does not focus buttons in Safari). */
  returnTo?: HTMLElement | null;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const copy = promptCopy(action, { title, company });
  const cont = jobContinue(slug, action);
  const q = cont ? `?continue=${encodeURIComponent(cont)}` : "";

  useEffect(() => {
    const opener = returnTo ?? (document.activeElement as HTMLElement | null);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden"; // the page behind does not scroll while the prompt is open
    const focusable = () =>
      Array.from(
        box.current?.querySelectorAll<HTMLElement>("a[href], button") ?? [],
      );
    focusable()[focusable().length - 1]?.focus(); // "Sign in": the step the prompt asks for
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "Tab") {
        const items = focusable();
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (!box.current?.contains(document.activeElement)) {
          // Focus got out (a tap on the text, say): bring it back in.
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      opener?.focus?.();
    };
    // Opens once per mount: the parent mounts it when the visitor taps, and unmounts it on close.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!cont) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink/50 sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="signin-prompt-h"
        aria-describedby="signin-prompt-text"
        className="w-full sm:max-w-[440px] rounded-t-2xl sm:rounded-2xl bg-white p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-xl"
      >
        <h2 id="signin-prompt-h" className="font-brand text-xl font-extrabold">
          {copy.heading}
        </h2>
        <p id="signin-prompt-text" className="mt-2 text-ink">
          {copy.body}
        </p>
        <p className="mt-2 text-sm text-slate">{PROMPT_RETURN_NOTE}</p>
        <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 px-3 font-bold text-slate hover:text-ink sm:order-none"
          >
            Not now
          </button>
          <Link
            href={`/signup${q}`}
            className="inline-flex min-h-11 items-center justify-center rounded-full border border-ink px-5 font-bold"
          >
            Join free
          </Link>
          <Link
            href={`/login${q}`}
            className="inline-flex min-h-11 items-center justify-center rounded-full bg-ink px-5 font-bold text-cream"
          >
            Sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
