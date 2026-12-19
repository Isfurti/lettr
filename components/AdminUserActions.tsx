"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function AdminUserActions({
  userId,
  currentPlan,
  emailVerified,
  paidPro = false,
  aiOptOut = false,
  isSelf = false,
}: {
  userId: string;
  currentPlan: string;
  emailVerified: boolean;
  /** On a Premium pass they paid for (passes don't renew, so there's nothing to cancel). */
  paidPro?: boolean;
  /** Asked support to stop keeping their AI examples. */
  aiOptOut?: boolean;
  /** This is the admin's own account. */
  isSelf?: boolean;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [justVerified, setJustVerified] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function call(url: string, body?: unknown): Promise<boolean> {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "That didn't work. Please try again.");
        return false;
      }
      return true;
    } catch {
      setError("Couldn't reach the server.");
      return false;
    } finally {
      setLoading(false);
    }
  }

  async function togglePlan() {
    const toPro = currentPlan !== "pro";
    const message = toPro
      ? "Give this user Premium for free? They won't be charged, and it shows as \"Premium · comp\"."
      : paidPro
      ? "This user paid for Premium. Only remove it after refunding them in Razorpay. Remove Premium now?"
      : "Remove this user's Premium access? They'll go back to the Free plan limits straight away.";
    if (!confirm(message)) return;
    if (await call(`/api/admin/users/${userId}/plan`, { plan: toPro ? "pro" : "free" })) router.refresh();
  }

  async function toggleAiOptOut() {
    const message = aiOptOut
      ? "Start keeping this user's anonymised AI examples again?"
      : "Stop keeping this user's anonymised AI examples and delete the ones already kept? Use this when they ask support to opt out.";
    if (!confirm(message)) return;
    if (await call(`/api/admin/users/${userId}/ai-opt-out`, { optOut: !aiOptOut })) router.refresh();
  }

  async function verifyEmail() {
    if (!confirm("Mark this email as verified? This also cancels the account's current password and signs it out. The owner then uses \"Forgot password\" to set a new one.")) return;
    if (await call(`/api/admin/users/${userId}/verify-email`)) {
      setJustVerified(true);
      router.refresh();
    }
  }

  async function deleteAccount() {
    if (!confirm("Permanently delete this user's account and all their resumes? This cannot be undone.")) return;
    if (await call(`/api/admin/users/${userId}/delete`)) router.push("/admin/users");
  }

  const btn = "text-sm border border-rule rounded-xl px-3 py-1.5 hover:bg-sand disabled:opacity-50";

  return (
    <div className="flex flex-col items-start sm:items-end gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {!emailVerified && !justVerified && (
          <button
            onClick={verifyEmail}
            disabled={loading}
            title="Manually mark this account's email as verified - useful if they're stuck unable to verify"
            className={btn}
          >
            Mark email verified
          </button>
        )}
        <button onClick={togglePlan} disabled={loading} className={btn}>
          {currentPlan === "pro" ? (paidPro ? "Remove Premium (after a refund)" : "Remove comped Premium") : "Give Premium (comp)"}
        </button>
        <button onClick={toggleAiOptOut} disabled={loading} className={btn}>
          {aiOptOut ? "Resume AI examples" : "Opt out of AI examples"}
        </button>
        <button
          onClick={deleteAccount}
          disabled={loading || isSelf}
          title={isSelf ? "You can't delete your own admin account here" : undefined}
          className="text-sm text-red-600 border border-red-200 rounded-xl px-3 py-1.5 hover:bg-red-50 disabled:opacity-40 disabled:hover:bg-transparent"
        >
          Delete account
        </button>
      </div>
      {error && <p className="text-xs text-red-600 max-w-xs">{error}</p>}
    </div>
  );
}
