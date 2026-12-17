"use client";

import { useEffect, useRef, useState } from "react";

/** Download my job data, Delete all my job data, and turning Suggested jobs back on afterwards. */
export function JobDataControls({ suggestedOff: initialOff, justDeleted = false, returnTo = "/dashboard/profile?job-data=deleted" }: { suggestedOff: boolean; justDeleted?: boolean; /** Where to go after everything is deleted (a same-site path). */ returnTo?: string }) {
  const [suggestedOff, setSuggestedOff] = useState(initialOff);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(justDeleted ? "Done. Your job data is deleted and Suggested jobs are off." : "");
  const [err, setErr] = useState("");
  const deleteBtn = useRef<HTMLButtonElement>(null);
  const cancelBtn = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);

  // Focus moves into the confirm box when it opens (on Cancel, the safe choice) and back to Delete when it closes.
  useEffect(() => {
    if (confirming) cancelBtn.current?.focus();
    else if (wasConfirming.current) deleteBtn.current?.focus();
    wasConfirming.current = confirming;
  }, [confirming]);

  async function download() {
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const res = await fetch("/api/account/job-data");
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setErr(body?.error ?? "We couldn't prepare that download. Please try again.");
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "lettr-job-data.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setErr("We couldn't prepare that download. Please try again.");
    } finally {
      setBusy(false);
    }
  }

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
    // Load the page again, so the profile page settings above show the deleted state (they would otherwise still
    // look editable, and saving them would make a new page).
    window.location.assign(returnTo);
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
        <button type="button" onClick={download} disabled={busy} className="min-h-11 rounded-lg border border-rule bg-white px-5 font-extrabold hover:border-ink disabled:opacity-60">
          Download my job data
        </button>
        {!confirming && (
          <button ref={deleteBtn} type="button" onClick={() => setConfirming(true)} className="min-h-11 rounded-lg border border-rule bg-white px-5 font-extrabold text-red-700 hover:border-red-700">
            Delete all my job data
          </button>
        )}
      </div>

      {confirming && (
        <div
          role="alertdialog"
          aria-labelledby="job-data-confirm-title"
          aria-describedby="job-data-confirm-text"
          onKeyDown={(e) => {
            if (e.key === "Escape" && !busy) setConfirming(false);
          }}
          className="mt-5 rounded-xl border-2 border-red-700 bg-white p-5"
        >
          <p id="job-data-confirm-title" className="font-extrabold">
            Delete all your job data?
          </p>
          <div id="job-data-confirm-text">
            <p className="mt-2 text-ink-soft">
              This permanently deletes your search profile, all Suggested and dismissed jobs, all job alerts and your profile page. The address of your profile page stops working for good (a page we took down is emptied and stays hidden). Suggested jobs will be switched off.
            </p>
            <p className="mt-2 text-ink-soft">
              A job you dismissed before can be suggested to you again if you turn Suggested jobs back on. Your tracker, resumes and tailored copies, and your account are not touched. Deleting your account is separate.
            </p>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" onClick={remove} disabled={busy} className="min-h-11 rounded-lg bg-red-700 px-5 font-extrabold text-white disabled:opacity-60">
              {busy ? "Deleting…" : "Yes, delete it all"}
            </button>
            <button ref={cancelBtn} type="button" onClick={() => setConfirming(false)} disabled={busy} className="min-h-11 px-3 font-bold text-brand-blue underline">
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
      <p role="status" className="mt-4 font-bold empty:hidden">
        {msg}
      </p>
      <p role="alert" className="mt-4 font-bold text-red-700 empty:hidden">
        {err}
      </p>
    </section>
  );
}
