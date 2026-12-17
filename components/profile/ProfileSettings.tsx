"use client";

import { useState } from "react";
import { HEADLINE_MAX } from "@/lib/profile-limits";

type Settings = {
  exists: boolean;
  slug: string | null;
  resumeId: string | null;
  headline: string;
  showCity: boolean;
  showLinks: boolean;
  hidden: boolean;
  takenDown: boolean;
  hiddenReason: string | null;
  under18: boolean;
  resumes: { id: string; title: string }[];
};

const WHY: Record<string, string> = {
  hidden: "Hidden: no other member can open it.",
  taken_down: "Taken down after a report. Contact support if you think that was a mistake.",
  no_resume: "Hidden: the resume behind it was deleted. Pick another resume below.",
  under_18: "Hidden: profiles are shown to other members only from age 18. Yours will show from your 18th birthday unless you hide it.",
  not_yet: "Not visible to other members yet. It will be, from the date in the email we send you.",
};

/** Settings for the member's profile page: which resume, a one-line headline, city and links, and the hide switch. */
export function ProfileSettings({ initial, origin }: { initial: Settings; origin: string }) {
  const [s, setS] = useState(initial);
  const [headline, setHeadline] = useState(initial.headline);
  const [resumeId, setResumeId] = useState(initial.resumeId ?? initial.resumes[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  async function save(patch: Record<string, unknown>) {
    setBusy(true);
    setErr("");
    setMsg("");
    const res = await fetch("/api/member-profile", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) }).catch(() => null);
    setBusy(false);
    const body = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok) {
      setErr(body?.error ?? "We couldn't save that. Please try again.");
      return;
    }
    setS(body);
    setHeadline(body.headline);
    setMsg("Saved.");
  }

  async function remove() {
    if (!window.confirm("Delete your profile page? Its address will stop working for good.")) return;
    setBusy(true);
    await fetch("/api/member-profile", { method: "DELETE" }).catch(() => null);
    window.location.reload();
  }

  if (s.resumes.length === 0) {
    return <p className="bg-white border border-rule rounded-2xl p-6">Make a resume first. Then you can share it here as a profile that other members can open.</p>;
  }

  const link = s.slug ? `${origin}/p/${s.slug}` : null;
  const card = "bg-white border border-rule rounded-2xl p-6";

  return (
    <div className="space-y-5">
      {s.exists && s.hiddenReason && <p className="rounded-xl bg-gold-soft px-4 py-3 text-sm font-bold">{WHY[s.hiddenReason]}</p>}
      {s.exists && !s.hiddenReason && <p className="rounded-xl bg-white border border-rule px-4 py-3 text-sm font-bold">Visible to other signed-in members who have your link. Search engines never see it.</p>}

      <section className={card}>
        <h2 className="font-bold mb-3">What it shows</h2>
        <label className="block text-sm font-bold" htmlFor="profile-resume">Resume</label>
        <select id="profile-resume" value={resumeId} onChange={(e) => setResumeId(e.target.value)} className="mt-1 w-full rounded-xl border border-rule p-3">
          {s.resumes.map((r) => (
            <option key={r.id} value={r.id}>{r.title}</option>
          ))}
        </select>
        <label className="block text-sm font-bold mt-4" htmlFor="profile-headline">Headline</label>
        <input id="profile-headline" value={headline} onChange={(e) => setHeadline(e.target.value)} maxLength={HEADLINE_MAX} placeholder="e.g. Data analyst, 4 years in retail" className="mt-1 w-full rounded-xl border border-rule p-3" />
        <label className="mt-4 flex items-start gap-2 text-sm">
          <input type="checkbox" checked={s.showCity} disabled={busy || !s.exists} onChange={(e) => save({ showCity: e.target.checked })} className="mt-1" />
          <span>Show my city (the location on the resume)</span>
        </label>
        <label className="mt-2 flex items-start gap-2 text-sm">
          <input type="checkbox" checked={s.showLinks} disabled={busy || !s.exists} onChange={(e) => save({ showLinks: e.target.checked })} className="mt-1" />
          <span>Show my LinkedIn and website links</span>
        </label>
        <p className="mt-4 text-sm text-ink-soft">
          Your email and phone are never shown. The resume download has no email, phone or links. Whatever you wrote in your summary and bullets is shown as you wrote it, so take any phone number or email out of the text.
          Your photo, date of birth, nationality and visa status are never shown.
        </p>
        <button type="button" disabled={busy || !resumeId} onClick={() => save({ resumeId, headline })} className="mt-4 rounded-full bg-ink text-white font-bold px-5 py-2.5 text-sm disabled:opacity-50">
          {s.exists ? "Save changes" : "Create my profile"}
        </button>
        {msg && <span className="ml-3 text-sm font-bold" role="status">{msg}</span>}
        {err && <p className="mt-3 text-sm text-red-700" role="alert">{err}</p>}
      </section>

      {s.exists && (
        <>
          <section className={card}>
            <h2 className="font-bold mb-1">Your link</h2>
            <p className="text-sm break-all">
              <a href={link ?? undefined} className="text-brand-blue underline">
                {link}
              </a>
            </p>
            <p className="text-sm text-ink-soft mt-1">The address is random. Only share it with people you want to see it.</p>
          </section>
          <section className={card}>
            <fieldset aria-describedby="who-sees-note">
              <legend className="font-bold mb-1">Who can see my profile</legend>
              <p id="who-sees-note" className="text-sm text-ink-soft mb-3">Phone, email and address are never shown. When hidden, nobody but you can open the page or download the resume.</p>
              <div className="grid gap-3">
                <label className="flex items-start gap-2 text-sm">
                  <input type="radio" name="who-sees" checked={!s.hidden} aria-disabled={busy || s.takenDown} onChange={() => { if (!busy && !s.takenDown) save({ hidden: false }); }} className="mt-1" />
                  <span><span className="font-bold">Members only</span><span className="block text-ink-soft">Signed-in Lettr members who have your link can see it.</span></span>
                </label>
                <label className="flex items-start gap-2 text-sm">
                  <input type="radio" name="who-sees" checked={s.hidden} aria-disabled={busy || s.takenDown} onChange={() => { if (!busy && !s.takenDown) save({ hidden: true }); }} className="mt-1" />
                  <span><span className="font-bold">Hidden</span><span className="block text-ink-soft">Only I can see it.</span></span>
                </label>
              </div>
            </fieldset>
            <button type="button" disabled={busy} onClick={remove} className="mt-4 text-sm underline text-red-700">
              Delete my profile page
            </button>
          </section>
        </>
      )}
    </div>
  );
}
