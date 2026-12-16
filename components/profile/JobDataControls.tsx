"use client";

import { useState } from "react";

/** Download my job data, Delete all my job data, and turning Suggested jobs back on afterwards. */
export function JobDataControls({ suggestedOff: initialOff }: { suggestedOff: boolean }) {
  const [suggestedOff, setSuggestedOff] = useState(initialOff);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  async function remove() {
    setBusy(true);
    setErr("");
    setMsg("");
    const res = await fetch("/api/account/job-data", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: true }) }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const body = res ? await res.json().catch(() => ({})) : {};
      setErr(body?.error ?? "We couldn't delete that. Please try again.");
      return;
    }
    setConfirming(false);
    setSuggestedOff(true);
    setMsg("Done. Your job data is deleted and Suggested jobs are off. Reload this page to see your profile page settings reset.");
  }

  async function turnOn() {
    setBusy(true);
    setErr("");
    setMsg("");
    const res = await fetch("/api/account/job-data", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ suggested: true }) }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      setErr("We couldn't turn that on. Please try again.");
      return;
    }
    setSuggestedOff(false);
    setMsg("Suggested jobs are on. Open your Applications page to start.");
  }

  return (
    <section aria-labelledby="job-data-heading" className="mt-12 border-t border-rule pt-8">
      <h2 id="job-data-heading" className="font-brand text-2xl font-extrabold">
        Your job data
      </h2>
      <p className="mt-2 text-ink-soft">
        Lettr keeps your job search profile, Suggested and dismissed jobs, job alerts and your profile page. You can download all of it, or delete it.
      </p>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <a href="/api/account/job-data" download className="inline-flex min-h-11 items-center rounded-lg border border-rule bg-white px-5 font-extrabold hover:border-ink">
          Download my job data
        </a>
        {!confirming && (
          <button type="button" onClick={() => setConfirming(true)} className="min-h-11 rounded-lg border border-rule bg-white px-5 font-extrabold text-red-700 hover:border-red-700">
            Delete all my job data
          </button>
        )}
      </div>

      {confirming && (
        <div role="alertdialog" aria-label="Delete all my job data" className="mt-5 rounded-xl border-2 border-red-700 bg-white p-5">
          <p className="font-extrabold">Delete all your job data?</p>
          <p className="mt-2 text-ink-soft">This permanently deletes your search profile, all Suggested and dismissed jobs, all job alerts and your profile page. Suggested jobs will be switched off.</p>
          <p className="mt-2 text-ink-soft">Your tracker, resumes and account are not touched. Deleting your account is separate.</p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" onClick={remove} disabled={busy} className="min-h-11 rounded-lg bg-red-700 px-5 font-extrabold text-white disabled:opacity-60">
              {busy ? "Deleting…" : "Yes, delete it all"}
            </button>
            <button type="button" onClick={() => setConfirming(false)} disabled={busy} className="min-h-11 px-3 font-bold text-brand-blue underline">
              Cancel
            </button>
          </div>
        </div>
      )}

      {suggestedOff && (
        <p className="mt-5 text-ink-soft">
          Suggested jobs are off.{" "}
          <button type="button" onClick={turnOn} disabled={busy} className="font-bold text-brand-blue underline disabled:opacity-60">
            Turn Suggested jobs on
          </button>
        </p>
      )}
      {msg && (
        <p role="status" className="mt-4 font-bold">
          {msg}
        </p>
      )}
      {err && (
        <p role="alert" className="mt-4 font-bold text-red-700">
          {err}
        </p>
      )}
    </section>
  );
}
