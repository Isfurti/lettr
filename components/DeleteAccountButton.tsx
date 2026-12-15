"use client";

import { useState } from "react";
import { signOut } from "next-auth/react";

export function DeleteAccountButton() {
  const [open, setOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // True once the server says the member has a Premium plan that still renews and needs an answer.
  const [askAboutPlan, setAskAboutPlan] = useState(false);
  const [planIds, setPlanIds] = useState<string[]>([]);
  const [choice, setChoice] = useState<boolean | null>(null);

  async function remove(endSubscription?: boolean) {
    setError(null);
    setLoading(true);
    setChoice(endSubscription ?? null);
    try {
      const res = await fetch("/api/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: confirmText, ...(endSubscription === undefined ? {} : { endSubscription }) }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 409 && body.needsChoice) {
        setLoading(false);
        setPlanIds(Array.isArray(body.subscriptionIds) ? body.subscriptionIds.filter((x: unknown) => typeof x === "string") : []);
        setAskAboutPlan(true);
        return;
      }
      if (!res.ok) {
        setLoading(false);
        setError(body.error ?? "Couldn't delete your account. Please contact support.");
        return;
      }
    } catch {
      setLoading(false);
      setError("Couldn't reach the server. Check your connection and try again.");
      return;
    }
    await signOut({ callbackUrl: "/" });
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="inline-flex items-center min-h-11 text-sm font-bold text-red-600 hover:underline">
        Delete my account
      </button>
    );
  }

  if (askAboutPlan) {
    return (
      <div className="border border-red-200 bg-red-50/60 rounded-2xl p-5 max-w-md">
        <p className="text-sm font-medium text-red-700 mb-1">End your subscription too?</p>
        <p className="text-sm text-slate mb-3">
          Your Premium plan renews automatically. If you end it, no more payments are taken. The period you already paid
          for is not refunded.
        </p>
        <p className="text-sm text-slate mb-3">
          If you keep it, your account is deleted but the subscription keeps charging you. To stop it you would need to
          cancel it with your bank or at Razorpay.
          {planIds.length > 0 && (
            <>
              {" "}Note your subscription {planIds.length > 1 ? "IDs" : "ID"} now, you will need {planIds.length > 1 ? "them" : "it"}:{" "}
              <strong className="break-all">{planIds.join(", ")}</strong>.
            </>
          )}
        </p>
        {error && <p className="text-xs text-red-700 mb-3">{error}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => remove(true)}
            disabled={loading}
            className="inline-flex items-center min-h-11 px-5 rounded-full bg-red-600 text-white text-sm font-bold disabled:opacity-40"
          >
            {loading && choice === true ? "Deleting…" : "Yes, end it and delete"}
          </button>
          <button
            onClick={() => remove(false)}
            disabled={loading}
            className="inline-flex items-center min-h-11 px-5 rounded-full border-2 border-ink text-sm font-bold disabled:opacity-40"
          >
            {loading && choice === false ? "Deleting…" : "No, only delete my account"}
          </button>
          <button
            onClick={() => { setOpen(false); setAskAboutPlan(false); setConfirmText(""); setError(null); }}
            disabled={loading}
            className="inline-flex items-center min-h-11 px-2 text-sm font-bold text-slate hover:text-ink"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="border border-red-200 bg-red-50/60 rounded-2xl p-5 max-w-md">
      <p className="text-sm font-medium text-red-700 mb-1">Delete your account permanently?</p>
      <p className="text-sm text-slate mb-3">
        This deletes your account, all your resumes and your history. It can&apos;t be undone. Type{" "}
        <strong>DELETE</strong> to confirm.
      </p>
      <input
        value={confirmText}
        onChange={(e) => setConfirmText(e.target.value)}
        aria-label="Type DELETE to confirm"
        className="field-input mb-3"
      />
      {error && <p className="text-xs text-red-700 mb-3">{error}</p>}
      <div className="flex items-center gap-3">
        <button
          onClick={() => remove()}
          disabled={confirmText !== "DELETE" || loading}
          className="inline-flex items-center min-h-11 px-5 rounded-full bg-red-600 text-white text-sm font-bold disabled:opacity-40"
        >
          {loading ? "Deleting…" : "Delete account"}
        </button>
        <button onClick={() => { setOpen(false); setConfirmText(""); setError(null); }} className="inline-flex items-center min-h-11 px-2 text-sm font-bold text-slate hover:text-ink">
          Cancel
        </button>
      </div>
    </div>
  );
}
