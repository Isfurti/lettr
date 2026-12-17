"use client";

import Link from "next/link";
import { useState } from "react";

export function ConfirmWorkEmail({ token }: { token: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "failed">(
    "idle",
  );
  const [err, setErr] = useState("");

  async function confirm() {
    setState("busy");
    setErr("");
    const res = await fetch("/api/settings/work-email/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    }).catch(() => null);
    if (res?.ok) {
      setState("done");
      return;
    }
    const body = res ? await res.json().catch(() => ({})) : {};
    setErr(body?.error ?? "We couldn't confirm that. Please try again.");
    setState("failed");
  }

  return (
    <div className="text-center">
      {state === "done" ? (
        <>
          <h1 className="font-brand font-extrabold text-3xl tracking-tight mb-2">
            Work email confirmed
          </h1>
          <p className="text-slate mb-6">Your work email is verified.</p>
          <Link
            href="/settings"
            className="inline-flex items-center justify-center w-full min-h-12 rounded-full bg-brand-blue text-white font-bold"
          >
            Back to Settings
          </Link>
        </>
      ) : (
        <>
          <h1 className="font-brand font-extrabold text-3xl tracking-tight mb-2">
            Confirm your work email
          </h1>
          <p className="text-slate mb-6">
            Press the button to add this work email to your Lettr account.
          </p>
          <button
            type="button"
            onClick={confirm}
            disabled={state === "busy" || !token}
            className="inline-flex items-center justify-center w-full min-h-12 rounded-full bg-brand-blue text-white font-bold disabled:opacity-60"
          >
            {state === "busy" ? "Confirming…" : "Confirm"}
          </button>
          <p role="alert" className="mt-4 font-bold text-red-700 empty:hidden">
            {err}
          </p>
        </>
      )}
    </div>
  );
}
