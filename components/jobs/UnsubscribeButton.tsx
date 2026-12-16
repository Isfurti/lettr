"use client";

import { useState } from "react";

/** The confirm step of the unsubscribe page: nothing is deleted until this button is pressed (POST). */
export function UnsubscribeButton({ token }: { token: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  async function go() {
    setState("busy");
    try {
      const res = await fetch(`/api/jobs/alerts/unsubscribe?token=${encodeURIComponent(token)}`, { method: "POST" });
      setState(res.ok ? "done" : "error");
    } catch {
      setState("error");
    }
  }
  if (state === "done") return <p className="font-bold">You&apos;re unsubscribed. We won&apos;t email this alert again.</p>;
  return (
    <div>
      <button type="button" onClick={go} disabled={state === "busy"} className="btn-press rounded-lg bg-gold px-5 py-2.5 font-extrabold text-ink shadow-[0_3px_0_var(--gold-deep)] disabled:opacity-60">
        {state === "busy" ? "Unsubscribing…" : "Unsubscribe"}
      </button>
      {state === "error" && (
        <p role="alert" className="mt-2 text-sm font-bold text-red-700">
          That didn&apos;t work. Please try again.
        </p>
      )}
    </div>
  );
}
