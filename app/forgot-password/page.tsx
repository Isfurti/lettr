"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CardPage } from "@/components/AuthShell";
import { ResetLinkSent, resetView } from "@/components/auth/ResetLinkSent";

/** Seconds before "Send it again" can be used. The server also limits how many reset emails one address gets. */
const RESEND_WAIT_SECONDS = 30;
/** The server sends at most 3 reset emails per address in 15 minutes: the first one and two more. After that the page stops offering the button. */
const MAX_RESENDS = 2;

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "unavailable">("idle");
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const [resent, setResent] = useState(false);
  const [sentOnce, setSentOnce] = useState(false);
  const [resends, setResends] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    const again = sentOnce;
    if (again && (wait > 0 || status === "sending" || resends >= MAX_RESENDS)) return;
    if (!email.trim()) {
      setError("Enter a full email address, like name@example.com.");
      return;
    }
    setStatus("sending");
    setError(null);
    setResent(false);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      if (!res.ok && res.status !== 400) throw new Error("server");
      if (res.status === 400) {
        setError("Enter a full email address, like name@example.com.");
        setStatus(again ? "sent" : "idle");
        return;
      }
      const body = await res.json().catch(() => ({}));
      if (body.emailEnabled === false) {
        setStatus("unavailable");
        return;
      }
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
      setStatus(again ? "sent" : "idle");
      return;
    }
    // Always show the same success state, regardless of whether the email
    // exists - the API deliberately doesn't reveal that either.
    setStatus("sent");
    setSentOnce(true);
    setResent(again);
    if (again) setResends((n) => n + 1);
    setWait(RESEND_WAIT_SECONDS);
  }

  return (
    <CardPage>
      {resetView(status, sentOnce) === "unavailable" ? (
        <div className="text-center">
          <h1 className="font-brand font-extrabold text-3xl tracking-tight mb-2">We&apos;ll reset it for you</h1>
          <p className="text-slate">
            Reset emails aren&apos;t switched on yet. Send us a message from the email you signed up with and we&apos;ll help you get back
            in.
          </p>
          <Link
            href="/support"
            className="mt-6 inline-flex items-center justify-center min-h-12 px-6 rounded-full bg-brand-blue text-white font-bold"
          >
            Contact support
          </Link>
        </div>
      ) : resetView(status, sentOnce) === "sent" ? (
        <ResetLinkSent
          email={email.trim()}
          wait={wait}
          sending={status === "sending"}
          resent={resent}
          error={error}
          canResend={resends < MAX_RESENDS}
          onResend={() => submit()}
        />
      ) : (
        <>
          <h1 className="font-brand font-extrabold text-3xl tracking-tight mb-2 text-center">Reset your password</h1>
          <p className="text-slate mb-6 text-center">
            Enter the email you joined with. We will send you a link to choose a new password.
          </p>
          <form onSubmit={submit} noValidate className="space-y-6">
            <div>
              <label htmlFor="forgot-email" className="text-sm font-bold text-slate">
                Email
              </label>
              <input
                id="forgot-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setError(null);
                }}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "forgot-email-error" : undefined}
                className={`field-input mt-1.5${error ? " field-input-error" : ""}`}
              />
              {error && (
                <p id="forgot-email-error" className="mt-1 text-sm font-bold text-red-700" role="alert">
                  {error}
                </p>
              )}
            </div>
            <button
              type="submit"
              disabled={status === "sending"}
              className="inline-flex items-center justify-center w-full min-h-12 rounded-full bg-brand-blue text-white font-bold disabled:opacity-60"
            >
              {status === "sending" ? "Sending…" : "Send reset link"}
            </button>
          </form>
        </>
      )}
      <p className="text-slate mt-8 text-center">
        <Link href="/login" className="font-bold text-brand-blue hover:underline">
          Back to sign in
        </Link>
      </p>
    </CardPage>
  );
}
