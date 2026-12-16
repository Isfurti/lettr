"use client";

import { useState } from "react";
import Link from "next/link";
import { VerifyEmailBanner } from "@/components/VerifyEmailBanner";

type AlertRow = { id: string; summary: string; frequency: "daily" | "weekly"; paused: boolean };
type Prefill = { q: string; place: string; country: string; remote: boolean };

function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

const FIELD = "mt-1 w-full rounded-lg border border-rule bg-white px-3 py-2.5";

/** Create, pause and delete job alerts. Everything goes through /api/jobs/alerts. */
export function AlertsManager(props: {
  initial: AlertRow[];
  limit: number | null;
  emailVerified: boolean;
  countries: string[];
  prefill: Prefill;
}) {
  const [alerts, setAlerts] = useState<AlertRow[]>(props.initial);
  // A country that is not in the list (a made-up link, or no current jobs there) is dropped, so the form shows what it will save.
  const [form, setForm] = useState({ ...props.prefill, country: props.countries.includes(props.prefill.country) ? props.prefill.country : "", frequency: "daily" as "daily" | "weekly" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; upgrade: boolean } | null>(null);

  async function call(method: string, body: unknown) {
    const res = await fetch("/api/jobs/alerts", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    return { res, data };
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { res, data } = await call("POST", form);
      if (!res.ok) {
        setError({ text: data.error ?? "We couldn't create the alert.", upgrade: Boolean(data.upgradeRequired) });
      } else {
        const a = data.alert;
        setAlerts((cur) => [...cur, { id: a.id, summary: a.summary, frequency: a.frequency, paused: a.paused }]);
        setForm({ q: "", place: "", country: "", remote: false, frequency: form.frequency });
      }
    } catch {
      setError({ text: "Couldn't reach the server. Try again.", upgrade: false });
    }
    setBusy(false);
  }

  async function patch(id: string, change: { paused?: boolean; frequency?: "daily" | "weekly" }) {
    setError(null);
    try {
      const { res, data } = await call("PATCH", { id, ...change });
      if (!res.ok) return setError({ text: data.error ?? "We couldn't change the alert.", upgrade: false });
      setAlerts((cur) => cur.map((a) => (a.id === id ? { ...a, frequency: data.alert.frequency, paused: data.alert.paused } : a)));
    } catch {
      setError({ text: "Couldn't reach the server. Try again.", upgrade: false });
    }
  }

  async function remove(id: string) {
    setError(null);
    try {
      const { res, data } = await call("DELETE", { id });
      if (!res.ok) return setError({ text: data.error ?? "We couldn't delete the alert.", upgrade: false });
      setAlerts((cur) => cur.filter((a) => a.id !== id));
    } catch {
      setError({ text: "Couldn't reach the server. Try again.", upgrade: false });
    }
  }

  return (
    <div>
      {!props.emailVerified && (
        <div>
          <p className="mb-2 text-slate">Alerts are sent to your email, so please verify it first.</p>
          <VerifyEmailBanner />
        </div>
      )}

      <form onSubmit={create} className="rounded-xl border border-rule bg-white p-5 grid gap-3 sm:grid-cols-2" aria-label="New job alert">
        <label className="block text-sm font-bold sm:col-span-2">
          Keywords
          <input value={form.q} onChange={(e) => setForm({ ...form, q: e.target.value })} maxLength={100} placeholder="e.g. product designer" className={FIELD} />
        </label>
        <label className="block text-sm font-bold">
          Place
          <input value={form.place} onChange={(e) => setForm({ ...form, place: e.target.value })} maxLength={80} placeholder="e.g. Bengaluru" className={FIELD} />
        </label>
        <label className="block text-sm font-bold">
          Country
          <select value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} className={FIELD}>
            <option value="">Any country</option>
            {props.countries.map((c) => (
              <option key={c} value={c}>
                {countryName(c)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm font-bold">
          <input type="checkbox" checked={form.remote} onChange={(e) => setForm({ ...form, remote: e.target.checked })} className="h-4 w-4" />
          Remote jobs only
        </label>
        <label className="block text-sm font-bold">
          How often
          <select value={form.frequency} onChange={(e) => setForm({ ...form, frequency: e.target.value === "weekly" ? "weekly" : "daily" })} className={FIELD}>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
          </select>
        </label>
        <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
          <button type="submit" disabled={busy || !props.emailVerified} className="btn-press rounded-lg bg-gold px-5 py-2.5 font-extrabold text-ink shadow-[0_3px_0_var(--gold-deep)] disabled:opacity-60">
            {busy ? "Creating…" : "Create alert"}
          </button>
          {error && (
            <p role="alert" className="text-sm font-bold text-red-700">
              {error.text}{" "}
              {error.upgrade && (
                <Link href="/pricing" className="underline">
                  See Premium
                </Link>
              )}
            </p>
          )}
        </div>
      </form>

      <h2 className="mt-8 font-brand text-2xl font-extrabold">Your alerts</h2>
      {alerts.length === 0 ? (
        <p className="mt-2 text-slate">You have no alerts yet.</p>
      ) : (
        <ul className="mt-3 grid gap-3">
          {alerts.map((a) => (
            <li key={a.id} className="rounded-xl border border-rule bg-white p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-bold break-words">{a.summary}</p>
                <p className="text-sm text-slate">
                  {a.frequency === "daily" ? "Daily" : "Weekly"}
                  {a.paused ? " · Paused" : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" aria-label={`Make this alert ${a.frequency === "daily" ? "weekly" : "daily"}: ${a.summary}`} onClick={() => patch(a.id, { frequency: a.frequency === "daily" ? "weekly" : "daily" })} className="min-h-11 px-3 font-bold text-brand-blue hover:underline">
                  Make {a.frequency === "daily" ? "weekly" : "daily"}
                </button>
                <button type="button" aria-label={`${a.paused ? "Resume" : "Pause"} alert: ${a.summary}`} onClick={() => patch(a.id, { paused: !a.paused })} className="min-h-11 px-3 font-bold text-brand-blue hover:underline">
                  {a.paused ? "Resume" : "Pause"}
                </button>
                <button type="button" aria-label={`Delete alert: ${a.summary}`} onClick={() => remove(a.id)} className="min-h-11 px-3 font-bold text-slate hover:text-ink hover:underline">
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {props.limit !== null && alerts.length > 0 && (
        <p className="mt-3 text-sm text-slate">
          {alerts.length} of {props.limit} alerts used.
        </p>
      )}
    </div>
  );
}
