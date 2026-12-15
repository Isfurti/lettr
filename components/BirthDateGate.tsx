"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { todayInIndia } from "@/lib/age";

// Pages a member can read without answering, so the terms they are agreeing to are never behind the question.
const OPEN_PATHS = ["/privacy", "/terms", "/support", "/refund-policy", "/delivery-policy"];

/**
 * Asks a signed-in member for their date of birth once, before anything else, whichever way they signed in.
 * It checks with the server after the page loads (the pages themselves stay cached and public), so a member
 * who already answered sees nothing at all.
 */
export function BirthDateGate() {
  const { status } = useSession();
  const pathname = usePathname();
  const [needed, setNeeded] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removed, setRemoved] = useState(false);

  useEffect(() => {
    if (status !== "authenticated") return;
    let cancelled = false;
    fetch("/api/account/birth-date")
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => {
        if (!cancelled && b?.needed === true) setNeeded(true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [status]);

  if (!needed || OPEN_PATHS.some((p) => pathname === p || pathname?.startsWith(`${p}/`))) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/account/birth-date", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ birthDate: value }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        // Already answered elsewhere (another tab): nothing left to ask.
        if (res.status === 409) setNeeded(false);
        else setError(body.error ?? "Couldn't save that. Please try again.");
        setBusy(false);
        return;
      }
      if (body.deleted) {
        setRemoved(true);
        setBusy(false);
        return;
      }
      setNeeded(false);
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#041632]/70 p-4" role="dialog" aria-modal="true" aria-labelledby="dob-title">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 text-ink shadow-xl">
        {removed ? (
          <>
            <h2 id="dob-title" className="font-brand text-2xl font-extrabold">You need to be 16 to use Lettr</h2>
            <p className="mt-3 text-slate">
              We have deleted the account you just made, and we did not keep the date you gave us. You are welcome back when you turn 16.
            </p>
            <button
              type="button"
              onClick={() => signOut({ callbackUrl: "/" })}
              className="btn-press mt-5 rounded-lg bg-gold px-5 py-2.5 font-extrabold text-ink shadow-[0_3px_0_var(--gold-deep)]"
            >
              OK
            </button>
          </>
        ) : (
          <form onSubmit={submit}>
            <h2 id="dob-title" className="font-brand text-2xl font-extrabold">One quick question</h2>
            <p className="mt-3 text-slate">
              What is your date of birth? You need to be at least 16 to use Lettr. We ask once and use it only to check your age.
            </p>
            <label className="mt-4 block text-sm font-bold">
              Date of birth
              <input
                type="date"
                required
                autoFocus
                value={value}
                min="1900-01-01"
                max={todayInIndia()}
                onChange={(e) => setValue(e.target.value)}
                className="mt-1 w-full rounded-lg border border-rule bg-white px-3 py-2.5 font-normal"
              />
            </label>
            {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
            <div className="mt-5 flex items-center gap-4">
              <button
                type="submit"
                disabled={busy || !value}
                className="btn-press rounded-lg bg-gold px-5 py-2.5 font-extrabold text-ink shadow-[0_3px_0_var(--gold-deep)] disabled:opacity-60"
              >
                Continue
              </button>
              <button type="button" onClick={() => signOut({ callbackUrl: "/" })} className="text-sm font-bold text-slate underline">
                Sign out
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
