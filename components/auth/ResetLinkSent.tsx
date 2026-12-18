/** "Check your email" after a reset link was asked for. Same words whether or not the address has an account. */
export function ResetLinkSent({
  email,
  wait,
  sending,
  resent,
  error,
  onResend,
}: {
  email: string;
  /** Seconds left before "Send it again" works; 0 when it is ready. */
  wait: number;
  sending: boolean;
  resent: boolean;
  error: string | null;
  onResend: () => void;
}) {
  return (
    <div className="text-center">
      <span
        className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-cream text-brand-blue"
        aria-hidden="true"
      >
        <svg
          width="28"
          height="28"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="m3 7 9 6 9-6" />
        </svg>
      </span>
      <h1 className="font-brand font-extrabold text-3xl tracking-tight mb-2">
        Check your email
      </h1>
      <p className="text-slate">
        If there is a Lettr account for{" "}
        <strong className="text-ink break-all">{email}</strong>, a reset link is
        on its way.
      </p>
      <div role="status" className="mt-6 min-h-5 text-sm font-bold text-slate">
        {resent && wait > 0 ? "Sent again." : ""}
      </div>
      {error && (
        <p className="text-sm font-bold text-red-700" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={onResend}
        disabled={wait > 0 || sending}
        className="mt-2 inline-flex items-center justify-center w-full min-h-12 rounded-full border-2 border-rule font-bold text-ink hover:border-ink disabled:opacity-60 disabled:hover:border-rule"
      >
        {sending
          ? "Sending…"
          : wait > 0
            ? `Send it again (${wait}s)`
            : "Send it again"}
      </button>
    </div>
  );
}
