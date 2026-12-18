"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { OAuthButtons } from "@/components/OAuthButtons";
import { afterSignIn, jobContinue, type JobAction } from "@/lib/after-sign-in";
import { SignInPrompt } from "@/components/jobs/SignInPrompt";
import { ReportJob } from "@/components/jobs/ReportJob";

const PROMPT: Record<JobAction, string> = {
  save: "Sign up to save this job",
  tailor: "Sign up to tailor your resume to this job",
  alert: "Sign up to create a job alert",
  // Not shown by any prompt: the "Your match" card has its own wording. It is here because every action needs a line.
  match: "Sign up to see how well you match this job",
  // Apply and Hide open the SignInPrompt, not this gate; they are here because every action needs a line.
  apply: "Sign up to apply",
  hide: "Sign up to hide this job",
  report: "Sign up to report this job",
};

/**
 * What a signed-out visitor sees after clicking Save, Tailor or Create alert: the action named, then email,
 * Google or LinkedIn. Every link carries job:<slug>:<action>, which afterSignIn turns back into this job.
 */
export function GatePrompt({ slug, action }: { slug: string; action: JobAction }) {
  const cont = jobContinue(slug, action);
  if (!cont) return null;
  const q = encodeURIComponent(cont);
  return (
    <div role="dialog" aria-label={PROMPT[action]} className="mt-4 rounded-xl border border-rule bg-white p-5">
      <p className="font-brand text-lg font-extrabold">{PROMPT[action]}</p>
      <p className="mt-1 text-slate">It is free, and you come straight back to this job.</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Link href={`/signup?continue=${q}`} className="rounded-lg bg-gold px-5 py-2.5 font-extrabold text-ink">
          Sign up with email
        </Link>
        <Link href={`/login?continue=${q}`} className="font-bold text-brand-blue underline">
          I already have an account
        </Link>
      </div>
      <OAuthButtons callbackUrl={afterSignIn(cont)} />
    </div>
  );
}

const BUTTONS: { action: JobAction; label: string }[] = [
  { action: "save", label: "Save job" },
  { action: "tailor", label: "Tailor my resume" },
  { action: "alert", label: "Create alert" },
];

/** The alerts page with this job's title (and country) filled in. The member still presses Create there. */
function alertHref(title: string, country: string | null): string {
  const p = new URLSearchParams({ q: title.slice(0, 100) });
  if (country) p.set("country", country);
  return `/jobs/alerts?${p.toString()}`;
}

type Saved = "unknown" | "no" | "yes";

/**
 * Save for members: remembers whether the job is already on the tracker, and after a sign-in that came from the
 * Save button (?action=save) asks once for confirmation instead of saving on its own, so a link can never save a
 * job for someone who only opened it.
 */
type JobFacts = { slug: string; title: string; country: string | null; company: string; applyUrl: string; applyLabel: string };

function MemberActions({ slug, title, country, company, applyUrl, applyLabel }: JobFacts) {
  const [saved, setSaved] = useState<Saved>("unknown");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; upgrade: boolean } | null>(null);
  const [confirming, setConfirming] = useState<"save" | "tailor" | "alert" | "apply" | "hide" | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/jobs/${encodeURIComponent(slug)}/save`)
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => {
        if (cancelled || !b) return;
        setSaved(b.saved ? "yes" : "no");
        const action = new URLSearchParams(window.location.search).get("action");
        if (action === "tailor") setConfirming("tailor");
        else if (action === "alert") setConfirming("alert");
        else if (action === "save" && !b.saved) setConfirming("save");
        else if (action === "match") clearAction(); // only brings the member back here: the match card shows on its own
        else if (action === "apply") setConfirming("apply");
        else if (action === "hide") {
          if (b.saved) {
            setMessage({ text: "You saved this job, so it stays. Remove it from your tracker first.", upgrade: false });
            clearAction();
          } else setConfirming("hide");
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [slug]);

  function clearAction() {
    const u = new URL(window.location.href);
    if (u.searchParams.has("action")) {
      u.searchParams.delete("action");
      window.history.replaceState(null, "", u.pathname + u.search);
    }
  }

  function dismissConfirm() {
    setConfirming(null);
    clearAction();
  }

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/jobs/${encodeURIComponent(slug)}/save`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        setSaved("yes");
        setConfirming(null);
        clearAction();
      } else {
        setMessage({ text: body.error ?? "Couldn't save this job. Try again.", upgrade: Boolean(body.upgradeRequired) });
      }
    } catch {
      setMessage({ text: "Couldn't reach the server. Try again.", upgrade: false });
    }
    setBusy(false);
  }

  async function hide() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/jobs/${encodeURIComponent(slug)}/dismiss`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        setHidden(true);
        setConfirming(null);
        clearAction();
      } else {
        setMessage({ text: body.error ?? "Couldn't hide this job. Try again.", upgrade: false });
      }
    } catch {
      setMessage({ text: "Couldn't reach the server. Try again.", upgrade: false });
    }
    setBusy(false);
  }

  if (saved === "unknown") return null;
  return (
    <div>
      {confirming === "apply" && (
        <div role="dialog" aria-label="Apply" className="mb-3 rounded-xl border border-rule bg-white p-4">
          <p className="font-bold">You are signed in. Open {company}&apos;s own page for {title}?</p>
          <div className="mt-3 flex items-center gap-3">
            <a
              href={applyUrl}
              target="_blank"
              rel="nofollow noopener noreferrer"
              onClick={dismissConfirm}
              autoFocus
              className="rounded-lg bg-gold px-5 py-2.5 font-extrabold text-ink"
            >
              {applyLabel}
            </a>
            <button type="button" onClick={dismissConfirm} className="font-bold text-brand-blue underline">
              Not now
            </button>
          </div>
        </div>
      )}
      {confirming === "hide" && (
        <div role="dialog" aria-label="Hide this job" className="mb-3 rounded-xl border border-rule bg-white p-4">
          <p className="font-brand text-lg font-extrabold">Hide this job?</p>
          <p className="mt-1 text-slate">
            {title} · {company} never comes back in your feeds.
          </p>
          <div className="mt-3 flex gap-3">
            <button type="button" onClick={hide} disabled={busy} autoFocus className="rounded-lg bg-gold px-5 py-2.5 font-extrabold text-ink disabled:opacity-60">
              Hide job
            </button>
            <button type="button" onClick={dismissConfirm} className="font-bold text-brand-blue underline">
              Not now
            </button>
          </div>
        </div>
      )}
      {hidden && (
        <p role="status" className="mb-3 rounded-lg border border-rule bg-white px-5 py-3 font-bold">
          Hidden. <Link href="/jobs" className="text-brand-blue underline">Back to jobs</Link>
        </p>
      )}
      {confirming === "save" && saved === "no" && (
        <div role="dialog" aria-label="Save this job" className="mb-3 rounded-xl border border-rule bg-white p-4">
          <p className="font-bold">Save this job to your tracker?</p>
          <div className="mt-3 flex gap-3">
            <button type="button" onClick={save} disabled={busy} className="rounded-lg bg-gold px-5 py-2.5 font-extrabold text-ink disabled:opacity-60">
              Save job
            </button>
            <button type="button" onClick={dismissConfirm} className="font-bold text-brand-blue underline">
              Not now
            </button>
          </div>
        </div>
      )}
      {confirming === "tailor" && (
        <div role="dialog" aria-label="Tailor my resume" className="mb-3 rounded-xl border border-rule bg-white p-4">
          <p className="font-bold">Tailor your resume to this job?</p>
          <div className="mt-3 flex items-center gap-3">
            <Link href={`/jobs/${encodeURIComponent(slug)}/tailor`} className="rounded-lg bg-gold px-5 py-2.5 font-extrabold text-ink">
              Tailor my resume
            </Link>
            <button type="button" onClick={dismissConfirm} className="font-bold text-brand-blue underline">
              Not now
            </button>
          </div>
        </div>
      )}
      {confirming === "alert" && (
        <div role="dialog" aria-label="Create a job alert" className="mb-3 rounded-xl border border-rule bg-white p-4">
          <p className="font-bold">Email you new jobs like this one?</p>
          <div className="mt-3 flex items-center gap-3">
            <Link href={alertHref(title, country)} className="rounded-lg bg-gold px-5 py-2.5 font-extrabold text-ink">
              Set up the alert
            </Link>
            <button type="button" onClick={dismissConfirm} className="font-bold text-brand-blue underline">
              Not now
            </button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {saved === "yes" ? (
          <p className="rounded-lg border border-rule bg-white px-5 py-3 font-extrabold">
            Saved to your tracker.{" "}
            <Link href="/dashboard/applications" className="text-brand-blue underline">
              View tracker
            </Link>
          </p>
        ) : (
          confirming !== "save" && (
            <button type="button" onClick={save} disabled={busy} className="rounded-lg border border-rule bg-white px-5 py-3 font-extrabold hover:border-ink disabled:opacity-60">
              Save job
            </button>
          )
        )}
        {confirming !== "tailor" && (
          <Link href={`/jobs/${encodeURIComponent(slug)}/tailor`} className="rounded-lg border border-rule bg-white px-5 py-3 font-extrabold hover:border-ink">
            Tailor my resume
          </Link>
        )}
        {confirming !== "alert" && (
          <Link href={alertHref(title, country)} className="rounded-lg border border-rule bg-white px-5 py-3 font-extrabold hover:border-ink">
            Create alert
          </Link>
        )}
      </div>
      <ReportJob slug={slug} title={title} company={company} />
      {message && (
        <p role="alert" className="mt-3 text-slate">
          {message.text}{" "}
          {message.upgrade && (
            <Link href="/pricing" className="font-bold text-brand-blue underline">
              See plans
            </Link>
          )}
        </p>
      )}
    </div>
  );
}

/**
 * Save and Tailor on a job page. The page itself is cached for everyone, so this decides in the browser who is
 * looking. Signed-out visitors get the gate; members get Save and a link to the Tailor page.
 */
export function JobActions(props: JobFacts) {
  const { slug, title, company } = props;
  const { status } = useSession();
  // "report it" in the scam banner links here with ?action=report: a visitor is asked to sign up first.
  const [asked, setAsked] = useState<JobAction | null>(() =>
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("action") === "report" ? "report" : null,
  );
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  if (status === "authenticated") return <MemberActions {...props} />;
  if (status !== "unauthenticated") return null;
  return (
    <div>
      <div className="flex flex-wrap gap-3">
        {BUTTONS.map((b) => (
          <button
            key={b.action}
            type="button"
            onClick={(e) => {
              setOpener(e.currentTarget);
              setAsked(b.action);
            }}
            className="rounded-lg border border-rule bg-white px-5 py-3 font-extrabold hover:border-ink"
          >
            {b.label}
          </button>
        ))}
      </div>
      {asked === "save" && <SignInPrompt action="save" slug={slug} title={title} company={company} returnTo={opener} onClose={() => setAsked(null)} />}
      {asked && asked !== "save" && <GatePrompt slug={slug} action={asked} />}
    </div>
  );
}
