"use client";

import { useEffect, useRef, useState } from "react";
import {
  REPORT_REASONS,
  REPORT_REASON_LABEL,
  type ReportReason,
} from "@/lib/job-report-reasons";

/** The form, without any state, so it can be rendered and checked without a browser. */
export function ReportForm({
  title,
  company,
  reason,
  busy,
  error,
  onPick,
  onSend,
  onCancel,
}: {
  title: string;
  company: string;
  reason: ReportReason | null;
  busy: boolean;
  error: string | null;
  onPick: (r: ReportReason) => void;
  onSend: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-label="Report this job"
      className="mb-3 rounded-xl border border-rule bg-white p-4"
    >
      <p className="font-brand text-lg font-extrabold">Report this job</p>
      <fieldset className="mt-2 min-w-0 border-0 p-0">
        <legend className="p-0 text-slate">
          What is wrong with {title} · {company}?
        </legend>
        <div className="mt-2 grid gap-0.5">
          {REPORT_REASONS.map((r) => (
            <label
              key={r}
              className="flex min-h-11 cursor-pointer items-center gap-3"
            >
              <input
                type="radio"
                name="report-reason"
                checked={reason === r}
                onChange={() => onPick(r)}
                className="h-5 w-5 shrink-0 accent-[#041632]"
              />
              <span className={reason === r ? "font-bold" : ""}>
                {REPORT_REASON_LABEL[r]}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {error && (
        <p role="alert" className="mt-2 text-slate">
          {error}
        </p>
      )}
      <div className="mt-3 flex items-center gap-3">
        <button
          type="button"
          onClick={onSend}
          disabled={!reason || busy}
          className="rounded-lg bg-gold px-5 py-2.5 font-extrabold text-ink disabled:opacity-60"
        >
          Send report
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="font-bold text-brand-blue underline"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

export function ReportSent({ onDone }: { onDone: () => void }) {
  return (
    <div
      role="status"
      className="mb-3 rounded-xl border border-rule bg-white p-4"
    >
      <p className="font-brand text-lg font-extrabold">
        Thanks, we got your report
      </p>
      <p className="mt-1 text-slate">Our team checks reported jobs.</p>
      <button
        type="button"
        onClick={onDone}
        autoFocus
        className="mt-3 rounded-lg border border-rule bg-white px-5 py-2.5 font-extrabold hover:border-ink"
      >
        Done
      </button>
    </div>
  );
}

/**
 * "Report this job" for a signed-in member: a quiet link, then the reasons, then a thank-you. Nothing is hidden or closed by a
 * report. Members only, because a report from nobody is free to repeat.
 */
export function ReportJob({
  slug,
  title,
  company,
}: {
  slug: string;
  title: string;
  company: string;
}) {
  // Coming back from a sign-in, or from "report it" in the scam banner, the form is already open.
  const [step, setStep] = useState<"closed" | "form" | "sent">(() =>
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("action") === "report" ? "form" : "closed",
  );
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    const u = new URL(window.location.href);
    if (u.searchParams.get("action") === "report") {
      u.searchParams.delete("action");
      window.history.replaceState(null, "", u.pathname + u.search);
    }
  }, []);

  // Cancel, Done and Escape put focus back on the link that opened the form, as the sign-in prompt does.
  useEffect(() => {
    if (step === "closed" && wasOpen.current) trigger.current?.focus();
    wasOpen.current = step !== "closed";
  }, [step]);

  async function send() {
    if (!reason) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/jobs/${encodeURIComponent(slug)}/report`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) setStep("sent");
      else
        setError(
          res.status === 401
            ? "Sign in again to report this job."
            : (body.error ?? "Couldn't send the report. Try again."),
        );
    } catch {
      setError("Couldn't reach the server. Try again.");
    }
    setBusy(false);
  }

  if (step === "sent") return <ReportSent onDone={() => setStep("closed")} />;
  if (step === "form")
    return (
      <ReportForm
        title={title}
        company={company}
        reason={reason}
        busy={busy}
        error={error}
        onPick={setReason}
        onSend={send}
        onCancel={() => {
          setStep("closed");
          setError(null);
        }}
      />
    );
  return (
    <button
      ref={trigger}
      type="button"
      onClick={() => {
        setReason(null);
        setStep("form");
      }}
      className="mt-3 min-h-11 text-sm font-bold text-slate underline hover:text-ink"
    >
      Report this job
    </button>
  );
}
