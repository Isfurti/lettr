"use client";

import { useEffect, useRef, useState } from "react";
import { followUpMailto } from "@/lib/follow-up";

/** The finished draft: the email as plain text, Copy, and a link that opens the member's own email app. */
export function FollowUpDraft({
  subject,
  body,
  copied,
  error = "",
  onCopy,
  onClose,
}: {
  subject: string;
  body: string;
  copied: boolean;
  error?: string;
  onCopy: () => void;
  onClose: () => void;
}) {
  return (
    <>
      <p className="text-sm text-ink-soft">Subject: {subject}</p>
      <p
        className="mt-2 whitespace-pre-line rounded-xl border border-rule bg-white p-4 text-[15px] leading-relaxed"
        data-testid="follow-up-body"
      >
        {body}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onCopy}
          className="inline-flex min-h-11 items-center rounded-full bg-ink px-6 font-bold text-cream hover:bg-brand-blue"
        >
          {copied ? "Copied" : "Copy"}
        </button>
        <a
          href={followUpMailto(subject, body)}
          className="inline-flex min-h-11 items-center rounded-full border border-ink px-6 font-bold"
        >
          Open in my email
        </a>
        <button
          type="button"
          onClick={onClose}
          className="min-h-11 px-4 font-bold text-slate"
        >
          Close
        </button>
      </div>
      <p role="status" aria-live="polite" className="sr-only">
        {copied ? "Copied to your clipboard" : ""}
      </p>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {error}
        </p>
      )}
      <p className="mt-3 text-xs text-ink-soft">
        Add the recruiter&apos;s name and check the details before you send.
        Lettr does not send it for you.
      </p>
    </>
  );
}

/** What a Free member sees: the feature is Premium only. */
export function FollowUpPremium({ onClose }: { onClose: () => void }) {
  return (
    <>
      <p className="text-[15px]">
        Follow-up email drafts are a Premium feature.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <a
          href="/pricing"
          className="inline-flex min-h-11 items-center rounded-full bg-ink px-6 font-bold text-cream hover:bg-brand-blue"
        >
          See Premium
        </a>
        <button
          type="button"
          onClick={onClose}
          className="min-h-11 px-4 font-bold text-slate"
        >
          Not now
        </button>
      </div>
    </>
  );
}

export type FollowUpResult = { subject: string; body: string };
type Reply =
  | { ok: true; result: FollowUpResult }
  | { ok: false; error: string; needsPro: boolean };

// One request per application at a time: a double render or a double click shares the same call, so one draft costs one AI call.
const inflight = new Map<string, Promise<Reply>>();

function requestFollowUp(applicationId: string): Promise<Reply> {
  const running = inflight.get(applicationId);
  if (running) return running;
  const p: Promise<Reply> = fetch("/api/ai/follow-up", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ applicationId }),
  })
    .then(async (res): Promise<Reply> => {
      const j = await res.json().catch(() => ({}));
      if (!res.ok)
        return {
          ok: false,
          error:
            j?.error ?? "Couldn't write a draft. Close this and try again.",
          needsPro: Boolean(j?.upgradeRequired),
        };
      return { ok: true, result: { subject: j.subject, body: j.body } };
    })
    .catch((): Reply => ({
      ok: false,
      error:
        "Couldn't write a draft. Check your connection, then close this and try again.",
      needsPro: false,
    }))
    .finally(() => inflight.delete(applicationId));
  inflight.set(applicationId, p);
  return p;
}

/** The dialog behind "Draft email" on a job in Applied. Free members get the Premium prompt and no AI call is made. */
export function FollowUpEmail({
  applicationId,
  title,
  premium,
  cached,
  onResult,
  onClose,
}: {
  applicationId: string;
  title: string;
  premium: boolean;
  /** A draft already written this visit: shown again without another AI call. */
  cached?: FollowUpResult;
  onResult?: (r: FollowUpResult) => void;
  onClose: () => void;
}) {
  const [fetched, setFetched] = useState<FollowUpResult | null>(null);
  const [error, setError] = useState("");
  const [needsPro, setNeedsPro] = useState(false);
  const [copied, setCopied] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const onResultRef = useRef(onResult);
  useEffect(() => {
    onCloseRef.current = onClose;
    onResultRef.current = onResult;
  });
  const result = cached ?? fetched;

  useEffect(() => {
    if (!premium || cached) return;
    let alive = true;
    requestFollowUp(applicationId).then((r) => {
      if (!alive) return;
      if (r.ok) {
        setFetched(r.result);
        onResultRef.current?.(r.result);
      } else {
        setError(r.error);
        setNeedsPro(r.needsPro);
      }
    });
    return () => {
      alive = false;
    };
  }, [applicationId, premium, cached]);

  // Escape closes; focus starts on Close and goes back to the button that opened this.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) =>
      e.key === "Escape" && onCloseRef.current();
    window.addEventListener("keydown", onKey);
    closeRef.current?.focus();
    return () => {
      window.removeEventListener("keydown", onKey);
      opener?.focus?.();
    };
  }, []);

  async function copy() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.body);
      setCopied(true);
      setError("");
    } catch {
      setError("Couldn't copy. Select the text and copy it.");
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-0 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="follow-up-title"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="max-h-[92vh] w-full overflow-y-auto overscroll-contain rounded-t-2xl bg-cream p-5 sm:max-w-xl sm:rounded-2xl sm:p-7">
        <div className="mb-3 flex items-center justify-between">
          <h2
            id="follow-up-title"
            className="font-brand text-2xl font-extrabold"
          >
            Follow-up email
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="h-11 w-11 rounded-full text-xl hover:bg-sand"
          >
            ✕
          </button>
        </div>
        <p className="mb-3 text-sm font-bold">{title}</p>
        {!premium ? (
          <FollowUpPremium onClose={onClose} />
        ) : result ? (
          <FollowUpDraft
            subject={result.subject}
            body={result.body}
            copied={copied}
            onCopy={copy}
            onClose={onClose}
          />
        ) : error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}{" "}
            {needsPro && (
              <a href="/pricing" className="font-bold underline">
                See Premium
              </a>
            )}
          </p>
        ) : (
          <p role="status" className="text-sm text-ink-soft">
            Writing your email…
          </p>
        )}
      </div>
    </div>
  );
}
