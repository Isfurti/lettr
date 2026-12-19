"use client";

import { useState } from "react";

/** Download my data: the JSON from /api/account/export. */
export function DownloadMyData() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function download() {
    setBusy(true);
    setErr("");
    try {
      const res = await fetch("/api/account/export");
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setErr(
          body?.error ?? "We couldn't prepare that download. Please try again.",
        );
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download =
        /filename="([^"]+)"/.exec(
          res.headers.get("Content-Disposition") ?? "",
        )?.[1] ?? "lettr-my-data.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch {
      setErr("We couldn't prepare that download. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={download}
        disabled={busy}
        className="min-h-11 rounded-lg border border-rule bg-white px-5 font-extrabold hover:border-ink disabled:opacity-60"
      >
        {busy ? "Preparing…" : "Download my data"}
      </button>
      <p className="text-sm text-ink-soft mt-2">
        Your account details, resumes (without photos), tracker and job data in
        one file.
      </p>
      <p role="alert" className="mt-2 font-bold text-red-700 empty:hidden">
        {err}
      </p>
    </div>
  );
}
