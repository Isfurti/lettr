"use client";

import { useState } from "react";
import { SectionIcon } from "@/components/settings/SectionIcon";

const input =
  "w-full min-h-11 rounded-lg border border-rule bg-white px-3 text-base focus:outline-none focus:ring-2 focus:ring-gold";
const label = "block text-sm font-bold mb-1";

/** Settings → Account: name, phone, and the optional work email with its verified badge. Email changes are not offered here. */
export function AccountCard({
  initial,
}: {
  initial: {
    name: string;
    email: string;
    emailVerified: boolean;
    phone: string;
    workEmail: string;
    workEmailVerified: boolean;
  };
}) {
  const [name, setName] = useState(initial.name);
  const [phone, setPhone] = useState(initial.phone);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState("");
  const [err, setErr] = useState("");
  const [work, setWork] = useState(initial.workEmail);
  const [workVerified, setWorkVerified] = useState(initial.workEmailVerified);
  const [savedWork, setSavedWork] = useState(initial.workEmail);
  const [workBusy, setWorkBusy] = useState(false);
  const [workMsg, setWorkMsg] = useState("");
  const [workErr, setWorkErr] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErr("");
    setSaved("");
    const res = await fetch("/api/settings/account", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, phone }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      const body = res ? await res.json().catch(() => ({})) : {};
      setErr(body?.error ?? "We couldn't save that. Please try again.");
      return;
    }
    setSaved("Saved.");
  }

  async function sendLink() {
    setWorkBusy(true);
    setWorkErr("");
    setWorkMsg("");
    const res = await fetch("/api/settings/work-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: work }),
    }).catch(() => null);
    setWorkBusy(false);
    if (!res?.ok) {
      const body = res ? await res.json().catch(() => ({})) : {};
      setWorkErr(body?.error ?? "We couldn't send that. Please try again.");
      return;
    }
    setWorkVerified(false);
    setSavedWork(work.trim().toLowerCase());
    setWorkMsg(
      "If that address can be used, an email is on its way. Open the link in it and press Confirm. The link works for 24 hours.",
    );
  }

  async function removeWork() {
    setWorkBusy(true);
    setWorkErr("");
    setWorkMsg("");
    const res = await fetch("/api/settings/work-email", {
      method: "DELETE",
    }).catch(() => null);
    setWorkBusy(false);
    if (!res?.ok) {
      setWorkErr("We couldn't remove that. Please try again.");
      return;
    }
    setWork("");
    setSavedWork("");
    setWorkVerified(false);
    setWorkMsg("Work email removed.");
  }

  return (
    <section
      id="account"
      aria-labelledby="settings-account"
      className="bg-white border border-rule rounded-2xl p-5 sm:p-6 scroll-mt-4"
    >
      <h2 id="settings-account" className="font-brand font-extrabold text-xl inline-flex items-center gap-2.5">
        <SectionIcon name="account" />
        Account
      </h2>
      <form onSubmit={save} className="mt-4 grid gap-4 max-w-xl">
        <div>
          <label htmlFor="s-name" className={label}>
            Name
          </label>
          <input
            id="s-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={100}
            autoComplete="name"
            className={input}
          />
        </div>
        <div>
          <p className={label}>Email</p>
          <p className="flex items-center gap-2 min-h-11">
            <span>{initial.email}</span>
            {initial.emailVerified && (
              <span className="rounded-full bg-gold/30 px-2 py-0.5 text-xs font-bold">
                Verified
              </span>
            )}
          </p>
          <p className="text-sm text-ink-soft">
            Job alerts and receipts go here.
          </p>
        </div>
        <div>
          <label htmlFor="s-phone" className={label}>
            Phone (optional)
          </label>
          <input
            id="s-phone"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            inputMode="tel"
            maxLength={20}
            autoComplete="tel"
            className={input}
          />
          <p className="text-sm text-ink-soft mt-1">
            Shown on your profile only if you switch it on under Profile → Contact details.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={saving}
            className="min-h-11 rounded-full bg-ink px-6 font-extrabold text-cream disabled:opacity-60"
          >
            {saving ? "Saving…" : "Save changes"}
          </button>
          <span role="status" className="font-bold empty:hidden">
            {saved}
          </span>
          <span role="alert" className="font-bold text-red-700 empty:hidden">
            {err}
          </span>
        </div>
      </form>

      <div className="mt-6 pt-5 border-t border-rule max-w-xl">
        <div className="flex items-center gap-2 mb-1">
          <label htmlFor="s-work" className="text-sm font-bold">
            Work email (optional)
          </label>
          {workVerified && (
            <span className="rounded-full bg-gold/30 px-2 py-0.5 text-xs font-bold">
              Verified
            </span>
          )}
        </div>
        <input
          id="s-work"
          type="email"
          value={work}
          onChange={(e) => setWork(e.target.value)}
          maxLength={254}
          autoComplete="off"
          className={input}
        />
        <p className="text-sm text-ink-soft mt-1">
          Optional. Verify it with a link we email to that address. Only company
          addresses work, not Gmail or similar.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={sendLink}
            disabled={
              workBusy ||
              !work.trim() ||
              (workVerified && work.trim().toLowerCase() === savedWork)
            }
            className="min-h-11 rounded-full border border-ink px-5 font-extrabold disabled:opacity-50"
          >
            {workBusy ? "Sending…" : "Send verification link"}
          </button>
          {savedWork && (
            <button
              type="button"
              onClick={removeWork}
              disabled={workBusy}
              className="min-h-11 px-3 font-bold text-brand-blue underline disabled:opacity-60"
            >
              Remove
            </button>
          )}
        </div>
        <p role="status" className="mt-3 font-bold empty:hidden">
          {workMsg}
        </p>
        <p role="alert" className="mt-3 font-bold text-red-700 empty:hidden">
          {workErr}
        </p>
      </div>
    </section>
  );
}
