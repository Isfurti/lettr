"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Admin buttons for one report: take the profile down, restore it, or dismiss the report. */
export function ProfileReportActions({ userId, reportId, status, takenDown }: { userId: string; reportId: string; status: string; takenDown: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function run(body: Record<string, unknown>) {
    setBusy(true);
    setErr("");
    const res = await fetch(`/api/admin/profiles/${encodeURIComponent(userId)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const b = res ? await res.json().catch(() => ({})) : {};
      setErr(b?.error ?? "That didn't work.");
      return;
    }
    router.refresh();
  }

  function takedown() {
    const reason = window.prompt("Reason for taking this profile down (kept in the audit log):");
    if (reason && reason.trim()) void run({ action: "takedown", reason: reason.trim() });
  }

  return (
    <div className="flex flex-wrap items-center gap-2 mt-3">
      {!takenDown && (
        <button type="button" disabled={busy} onClick={takedown} className="rounded-full bg-red-600 text-white text-xs font-bold px-4 py-1.5 disabled:opacity-50">
          Take profile down
        </button>
      )}
      {takenDown && (
        <button type="button" disabled={busy} onClick={() => run({ action: "restore" })} className="rounded-full border border-ink text-xs font-bold px-4 py-1.5 disabled:opacity-50">
          Restore profile
        </button>
      )}
      {status === "open" && (
        <button type="button" disabled={busy} onClick={() => run({ action: "dismiss", reportId })} className="rounded-full border border-rule text-xs font-bold px-4 py-1.5 disabled:opacity-50">
          Dismiss report
        </button>
      )}
      {err && <span className="text-xs text-red-700" role="alert">{err}</span>}
    </div>
  );
}
