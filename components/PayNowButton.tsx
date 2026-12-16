"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/** Opens Razorpay's page where the member pays a renewal that failed. */
export function PayNowButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  // Coming back with the browser's Back button restores the page as it was left: not stuck on "Opening…".
  useEffect(() => {
    const reset = () => setBusy(false);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  async function pay() {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const res = await fetch("/api/billing/subscription/pay-link", { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? "We couldn't open the payment page.");
      if (body.alreadyPaid) {
        setNote("Razorpay has your payment. Premium will be back in a few minutes.");
        setBusy(false);
        router.refresh();
        return;
      }
      window.location.assign(body.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "We couldn't open the payment page.");
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={pay}
        disabled={busy}
        className="btn-press inline-flex items-center justify-center min-h-11 px-5 rounded-full font-extrabold bg-gold text-ink shadow-[0_4px_0_var(--gold-deep)] disabled:opacity-60"
      >
        {busy ? "Opening…" : "Pay now"}
      </button>
      {note && <p className="text-sm text-slate">{note}</p>}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
