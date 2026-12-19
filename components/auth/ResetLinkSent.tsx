"use client";

import { useEffect, useRef } from "react";

export type ResetStatus = "idle" | "sending" | "sent" | "unavailable";

/**
 * Which screen the forgot-password page shows. Once a link has been sent the "Check your email" screen stays, also while a second
 * send is on its way, so nothing flickers and keyboard focus is not lost.
 */
export function resetView(
  status: ResetStatus,
  sentOnce: boolean,
): "form" | "sent" | "unavailable" {
  if (status === "unavailable") return "unavailable";
  return sentOnce ? "sent" : "form";
}

/** "Check your email" after a reset link was asked for. Same words whether or not the address has an account. */
export function ResetLinkSent({
  email,
  wait,
  sending,
  resent,
  error,
  canResend,
  onResend,
}: {
  email: string;
  /** Seconds left before "Send it again" works; 0 when it is ready. */
  wait: number;
  sending: boolean;
  resent: boolean;
  error: string | null;
  /** False once the most resends the server allows have been used. */
  canResend: boolean;
  onResend: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  // Move to the new screen once, so a screen reader says it and the keyboard is not left on a button that has gone.
  useEffect(() => heading.current?.focus(), []);
  const blocked = wait > 0 || sending;

  return (
    <div className="text-center">
      <span
        className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-cream text-brand-blue"
        aria-hidden="true"
      >
        <svg
          width="28"
          height="28"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="m3 7 9 6 9-6" />
        </svg>
      </span>
      <h1
        ref={heading}
        tabIndex={-1}
        className="font-brand font-extrabold text-3xl tracking-tight mb-2 outline-none"
      >
        Check your email
      </h1>
      <p className="text-slate">
        If there is a Lettr account for{" "}
        <strong className="text-ink break-all">{email}</strong>, a reset link is
        on its way.
      </p>
      <div role="status" className="mt-6 min-h-5 text-sm font-bold text-slate">
        {resent && wait > 0 ? "Sent again." : ""}
      </div>
      {error && (
        <p className="text-sm font-bold text-red-700" role="alert">
          {error}
        </p>
      )}
      {canResend ? (
        <>
          <button
            type="button"
            onClick={onResend}
            aria-disabled={blocked}
            aria-describedby={wait > 0 ? "resend-wait" : undefined}
            className={`mt-2 inline-flex items-center justify-center w-full min-h-12 rounded-full border-2 border-rule font-bold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue ${blocked ? "opacity-60 cursor-not-allowed" : "hover:border-ink"}`}
          >
            {sending ? "Sending…" : "Send it again"}
            {wait > 0 && !sending && (
              <span aria-hidden="true" className="ml-1.5">
                ({wait}s)
              </span>
            )}
          </button>
          {wait > 0 && (
            <span id="resend-wait" className="sr-only">
              You can send it again in a moment.
            </span>
          )}
        </>
      ) : (
        <p className="mt-2 text-sm text-slate">
          Still nothing? Check your spam folder, or ask us for help on the
          support page.
        </p>
      )}
    </div>
  );
}
