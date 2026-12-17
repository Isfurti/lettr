"use client";

import { useState } from "react";
import Link from "next/link";
import type { ResumeData } from "@/lib/types";
import type { Allowance } from "@/lib/free-usage";
import type { UsagePeriod } from "@/lib/limits";
import { useTailor } from "@/components/builder/useTailor";
import { ResumePreview } from "@/components/ResumeEditor";
import { trackResumeDownload } from "@/lib/analytics";

const BTN =
  "inline-flex items-center justify-center min-h-11 md:min-h-9 px-4 rounded-full text-[13px] font-bold border disabled:opacity-60";
const CARD = "bg-white border border-rule rounded-2xl p-4";

/** One suggested change: what the resume says now, what it could say, and Accept or Skip. Other wordings are one tap away. */
function ChangeCard({
  label,
  before,
  options,
  pick,
  onPick,
}: {
  label: string;
  before: string;
  options: string[];
  /** Index of the accepted wording, or null/undefined when none is accepted. */
  pick: number | null | undefined;
  onPick: (n: number | null) => void;
}) {
  const [shown, setShown] = useState(0);
  const [skipped, setSkipped] = useState(false);
  const accepted = pick !== null && pick !== undefined;
  return (
    <li
      role="group"
      aria-label={label}
      className="rounded-xl border border-rule p-3"
    >
      <p
        aria-hidden="true"
        className="text-xs font-bold uppercase tracking-[0.08em] text-ink-soft"
      >
        {label}
      </p>
      <p className="mt-2 text-[11px] font-bold text-ink-soft">Before</p>
      <p className="text-[13px] break-words">{before}</p>
      <p className="mt-2 text-[11px] font-bold text-brand-blue">
        After{options.length > 1 ? ` (${shown + 1} of ${options.length})` : ""}
      </p>
      <p className="text-[13px] break-words rounded-lg bg-brand-blue-soft px-2.5 py-2">
        {options[shown]}
      </p>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {accepted && pick === shown ? (
          <>
            <span className="text-[13px] font-bold text-brand-blue">
              Accepted
            </span>
            <button
              type="button"
              onClick={() => onPick(null)}
              aria-label={`Undo accepting: ${label}`}
              className={`${BTN} border-[#c9c2b0] bg-white`}
            >
              Undo
            </button>
          </>
        ) : skipped ? (
          <>
            <span className="text-[13px] font-bold text-ink-soft">Skipped</span>
            <button
              type="button"
              onClick={() => setSkipped(false)}
              aria-label={`Undo skipping: ${label}`}
              className={`${BTN} border-[#c9c2b0] bg-white`}
            >
              Undo
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => {
                onPick(shown);
                setSkipped(false);
              }}
              aria-label={`Accept: ${label}`}
              className={`${BTN} bg-ink text-cream border-ink`}
            >
              Accept
            </button>
            <button
              type="button"
              onClick={() => {
                onPick(null);
                setSkipped(true);
              }}
              aria-label={`Skip: ${label}`}
              className={`${BTN} border-ink bg-white`}
            >
              Skip
            </button>
          </>
        )}
        {options.length > 1 && !skipped && (
          <button
            type="button"
            onClick={() => {
              setShown((shown + 1) % options.length);
              // A different wording is a new choice: the one accepted before no longer stands.
              if (accepted) onPick(null);
            }}
            aria-label={`Another wording: ${label}`}
            className="text-xs font-bold text-brand-blue underline min-h-11 md:min-h-0"
          >
            Another wording
          </button>
        )}
      </div>
    </li>
  );
}

/**
 * The Tailor page body, from the design: what the job asks for, the suggested changes (Before, After, Accept or Skip),
 * and the resume as it would read with the accepted changes, with Download PDF and Save as new version. The member's
 * original resume is never changed: accepted changes are saved as a copy.
 */
export function TailorWorkbench({
  data,
  template,
  resumeId,
  jobPost,
  setJobPost,
  isPro,
  allowance,
  period,
  onSaved,
  saveNotice,
}: {
  data: ResumeData;
  template: string;
  resumeId: string;
  jobPost: string;
  setJobPost: (v: string) => void;
  isPro: boolean;
  allowance?: Allowance;
  period?: UsagePeriod;
  onSaved?: (version: {
    id: string;
    versionName: string;
  }) => Promise<void> | void;
  /** A problem after saving (for example the tracker link), shown next to the Save button. */
  saveNotice?: string | null;
}) {
  const t = useTailor({ data, resumeId, jobPost, allowance, onSaved });
  const { proposal } = t;
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pdfUpgrade, setPdfUpgrade] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const asked = proposal ? proposal.matched.length + proposal.gaps.length : 0;

  async function downloadPdf() {
    setPdfError(null);
    setPdfUpgrade(false);
    setDownloading(true);
    try {
      const res = await fetch("/api/resumes/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resume: t.preview, template }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setPdfUpgrade(res.status === 402);
        return setPdfError(
          body.error ?? "Couldn't create the PDF. Please try again.",
        );
      }
      trackResumeDownload("pdf");
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `${(t.preview.contact.fullName || "resume").trim().replace(/\s+/g, "_")}.pdf`;
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Some browsers (Safari, Firefox) start the download after click() returns.
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch {
      setPdfError(
        "Couldn't reach the server to make your PDF. Check your connection and try again.",
      );
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[210px_minmax(0,1fr)_330px] xl:items-start">
      {/* 1. What the job asks for */}
      <section aria-label="What the job asks for" className={CARD}>
        <h2 className="font-brand font-bold text-base">
          What the job asks for
        </h2>
        {proposal ? (
          <>
            <ul className="mt-3 flex flex-wrap gap-2">
              {proposal.matched.map((k) => (
                <li
                  key={`m-${k}`}
                  className="rounded-full px-3 py-1 text-xs font-bold bg-brand-blue-soft text-brand-blue"
                >
                  <span aria-hidden="true">✓ </span>
                  {k}
                  <span className="sr-only">, already in your resume</span>
                </li>
              ))}
              {proposal.gaps.map((k) => (
                <li
                  key={`g-${k}`}
                  className="rounded-full px-3 py-1 text-xs font-bold border border-rule text-ink-soft"
                >
                  <span aria-hidden="true">+ </span>
                  {k}
                  <span className="sr-only">, not on your resume</span>
                </li>
              ))}
            </ul>
            {asked > 0 && (
              <p className="mt-3 text-[13px] text-ink-soft">
                {proposal.matched.length} of {asked} already in your resume.
                {proposal.gaps.length > 0
                  ? ` Add ${proposal.gaps.slice(0, 2).join(" or ")} only if you have used ${proposal.gaps.length === 1 ? "it" : "them"}.`
                  : ""}
              </p>
            )}
          </>
        ) : (
          <p className="mt-2 text-[13px] text-ink-soft">
            Tailor your resume to see which of the skills this job asks for are
            already on it.
          </p>
        )}
        <details className="mt-3" open={!proposal}>
          <summary className="cursor-pointer text-xs font-bold text-brand-blue underline min-h-11 md:min-h-0 flex items-center">
            Job post
          </summary>
          <textarea
            value={jobPost}
            onChange={(e) => setJobPost(e.target.value)}
            rows={8}
            maxLength={8000}
            aria-label="Job post"
            className="mt-2 w-full rounded-xl border border-rule bg-white p-2.5 text-xs"
            placeholder="Paste the full job description here"
          />
        </details>
        <button
          type="button"
          onClick={t.run}
          disabled={
            t.busy || t.tooShort || t.left === 0 || allowance?.limit === 0
          }
          className={`${BTN} mt-3 w-full bg-gold border-gold text-ink`}
        >
          {t.busy
            ? "Tailoring…"
            : proposal
              ? "Tailor again"
              : "Tailor my resume"}
        </button>
        {t.left !== null && (
          <p className="mt-2 text-xs text-ink-soft">
            {allowance?.limit === 0
              ? "Premium feature"
              : t.left === 0
                ? "No tries left"
                : `${t.left} ${period === "month" ? "left this month" : "free try left"}`}
          </p>
        )}
        {t.tooShort && jobPost.length > 0 && (
          <p className="mt-2 text-xs text-ink-soft">Paste a longer job post.</p>
        )}
      </section>

      {/* 2. Suggested changes */}
      <section aria-label="Suggested changes" className={CARD}>
        <h2 className="font-brand font-bold text-base">Suggested changes</h2>
        {t.error && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {t.error.text}{" "}
            {t.error.upgrade && (
              <Link href="/pricing" className="underline text-brand-blue">
                See Premium
              </Link>
            )}
          </p>
        )}
        <div aria-live="polite">
          {!proposal ? (
            <p className="mt-2 text-[13px] text-ink-soft">
              Lettr suggests wording that fits the job, using only what is
              already on your resume. You accept or skip each change, and your
              original is never changed.
            </p>
          ) : (
            <div>
              <ul key={t.round} className="mt-3 grid gap-3">
                {proposal.skillOrder && (
                  <ChangeCard
                    label="Skills order"
                    before={data.skills.join(" · ")}
                    options={[proposal.skillOrder.join(" · ")]}
                    pick={t.skillsPick ? 0 : null}
                    onPick={(n) => t.setSkillsPick(n !== null)}
                  />
                )}
                {proposal.summaryOptions.length > 0 && (
                  <ChangeCard
                    label="Summary"
                    before={data.summary}
                    options={proposal.summaryOptions}
                    pick={t.summaryPick}
                    onPick={t.setSummaryPick}
                  />
                )}
                {proposal.bullets.map((b) => {
                  const key = `${b.id}:${b.i}`;
                  return (
                    <ChangeCard
                      key={key}
                      label="Experience bullet"
                      before={b.before}
                      options={b.options}
                      pick={t.bulletPick[key]}
                      onPick={(n) =>
                        t.setBulletPick((p) => ({ ...p, [key]: n }))
                      }
                    />
                  );
                })}
              </ul>
              {proposal.skillNote && (
                <p className="mt-3 text-[13px] text-ink-soft">
                  {proposal.skillNote}
                </p>
              )}
              {!proposal.skillOrder &&
                proposal.summaryOptions.length === 0 &&
                proposal.bullets.length === 0 && (
                  <p className="mt-3 text-[13px] text-ink-soft">
                    Nothing to change: your resume already fits this job.
                  </p>
                )}
              {proposal.noSafeRewrite.length > 0 && (
                <p className="mt-3 text-xs text-ink-soft">
                  {proposal.noSafeRewrite.length} bullet(s) were left as they
                  are because a rewrite would have added something you did not
                  write.
                </p>
              )}
            </div>
          )}
        </div>
      </section>

      {/* 3. Resume preview */}
      <section aria-label="Resume preview" className={CARD}>
        <h2 className="font-brand font-bold text-base">Resume preview</h2>
        <p className="text-xs text-ink-soft mt-0.5">
          {t.changeCount === 0
            ? "Your resume as it is now."
            : `With ${t.changeCount} accepted change${t.changeCount === 1 ? "" : "s"}.`}
        </p>
        <div className="mt-3 overflow-hidden rounded-xl border border-rule bg-sand">
          <div style={{ zoom: 0.46 }}>
            <ResumePreview data={t.preview} template={template} />
          </div>
        </div>
        <div className="mt-3 grid gap-2">
          <button
            type="button"
            onClick={downloadPdf}
            disabled={downloading}
            className={`${BTN} border-ink bg-white`}
          >
            {downloading ? "Making PDF…" : "Download PDF"}
          </button>
          {pdfError && (
            <p role="alert" className="text-xs text-red-700">
              {pdfError}{" "}
              {pdfUpgrade && (
                <Link
                  href="/pricing"
                  className="underline text-brand-blue font-bold"
                >
                  See Premium
                </Link>
              )}
            </p>
          )}
          {isPro ? (
            <>
              <label className="block text-xs font-bold">
                Name this version
                <input
                  value={t.name}
                  onChange={(e) => t.setName(e.target.value)}
                  maxLength={60}
                  placeholder="For example: Data analyst"
                  className="mt-1 w-full rounded-full border border-[#c9c2b0] bg-white px-4 min-h-11 text-[13px] font-normal"
                />
              </label>
              <button
                type="button"
                onClick={t.save}
                disabled={t.saving || t.saved || t.changeCount === 0}
                className={`${BTN} bg-ink text-cream border-ink`}
              >
                {t.saving
                  ? "Saving…"
                  : t.saved
                    ? "Saved as a new version"
                    : t.changeCount === 0
                      ? "Accept a change to save"
                      : "Save as new version"}
              </button>
              {t.saveError && (
                <p role="alert" className="text-xs text-red-700">
                  {t.saveError.text}{" "}
                  {t.saveError.upgrade && (
                    <Link
                      href="/pricing"
                      className="underline text-brand-blue font-bold"
                    >
                      See Premium
                    </Link>
                  )}
                </p>
              )}
              {saveNotice && (
                <p role="alert" className="text-xs text-red-700">
                  {saveNotice}
                </p>
              )}
            </>
          ) : (
            <p className="text-[13px]">
              Saving a tailored version is a Premium feature.{" "}
              <Link
                href="/pricing"
                className="underline text-brand-blue font-bold"
              >
                See Premium
              </Link>
            </p>
          )}
          <p className="text-xs text-ink-soft">
            Your original resume stays as it is.
          </p>
        </div>
      </section>
    </div>
  );
}
