"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type Act = "hide" | "restore" | "warn" | "unwarn";

/** Admin buttons for one reported job: hide it or restore it, and turn its scam-warning banner on or off. */
export function JobReportActions({
  slug,
  status,
  hiddenReason,
  warned,
}: {
  slug: string;
  status: string;
  hiddenReason: string | null;
  warned: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function run(action: Act) {
    setBusy(true);
    setErr("");
    const res = await fetch(`/api/admin/jobs/${encodeURIComponent(slug)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const b = res ? await res.json().catch(() => ({})) : {};
      setErr(b?.error ?? "That didn't work.");
      return;
    }
    router.refresh();
  }

  const hidden = status === "hidden";
  const byFilter = hidden && hiddenReason !== "admin";
  const btn =
    "rounded-full border text-xs font-bold px-3 py-1 disabled:opacity-50";
  return (
    <div className="flex flex-wrap items-center gap-2">
      {status === "active" && (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            window.confirm(
              "Hide this job for everyone? Its page will show not found.",
            ) && void run("hide")
          }
          className={`${btn} border-red-600 bg-red-600 text-white`}
        >
          Hide job
        </button>
      )}
      {hidden && !byFilter && (
        <button
          type="button"
          disabled={busy}
          onClick={() => run("restore")}
          className={`${btn} border-ink`}
        >
          Restore job
        </button>
      )}
      {byFilter && <span className="text-xs">Hidden by the scam filter</span>}
      {!warned ? (
        <button
          type="button"
          disabled={busy || hidden}
          onClick={() => run("warn")}
          className={`${btn} border-ink`}
        >
          Show scam warning
        </button>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => run("unwarn")}
          className={`${btn} border-rule`}
        >
          Remove warning
        </button>
      )}
      {err && (
        <span role="alert" className="text-xs text-red-700">
          {err}
        </span>
      )}
    </div>
  );
}
