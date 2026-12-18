"use client";

import { useState } from "react";
import { REPORT_REASONS, REPORT_REASON_LABELS, type ReportReason } from "@/lib/report-reasons";

/** "Report this profile": five reasons and an optional note. An admin looks at every report. */
export function ReportProfileButton({ slug, withSeparator = false }: { slug: string; withSeparator?: boolean }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason | "">("");
  const [details, setDetails] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState("");

  async function send() {
    if (!reason) return;
    setState("sending");
    const res = await fetch("/api/member-profile/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug, reason, details }),
    }).catch(() => null);
    if (res?.ok) {
      setState("sent");
      return;
    }
    const body = res ? await res.json().catch(() => ({})) : {};
    setError(body?.error ?? "We couldn't send that. Please try again.");
    setState("error");
  }

  if (state === "sent") return <p className="text-sm font-bold">Thanks. We&apos;ll look at this profile.</p>;
  if (!open) {
    return (
      <>
        {withSeparator && <span aria-hidden="true">·</span>}
        <button type="button" onClick={() => setOpen(true)} className="inline-flex min-h-11 items-center text-xs underline text-ink-soft">
          Report profile
        </button>
      </>
    );
  }
  return (
    <div className="w-full mt-2 bg-white border border-rule rounded-2xl p-5 text-sm text-ink">
      <p className="font-bold mb-3">What&apos;s wrong with this profile?</p>
      <div className="space-y-2">
        {REPORT_REASONS.map((r) => (
          <label key={r} className="flex items-start gap-2 text-sm">
            <input type="radio" name="reason" value={r} checked={reason === r} onChange={() => setReason(r)} className="mt-1" />
            <span>{REPORT_REASON_LABELS[r]}</span>
          </label>
        ))}
      </div>
      <label className="block mt-3 text-sm font-bold" htmlFor="report-details">
        Anything we should know? (optional)
      </label>
      <textarea
        id="report-details"
        value={details}
        onChange={(e) => setDetails(e.target.value)}
        maxLength={1000}
        rows={3}
        className="mt-1 w-full rounded-xl border border-rule p-3 text-sm"
      />
      {state === "error" && <p className="mt-2 text-sm text-red-700" role="alert">{error}</p>}
      <div className="mt-3 flex gap-3">
        <button type="button" disabled={!reason || state === "sending"} onClick={send} className="rounded-full bg-ink text-white font-bold px-5 py-2 text-sm disabled:opacity-50">
          {state === "sending" ? "Sending…" : "Send report"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="text-sm underline">
          Cancel
        </button>
      </div>
    </div>
  );
}
