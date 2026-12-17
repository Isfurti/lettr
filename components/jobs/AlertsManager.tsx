"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { VerifyEmailBanner } from "@/components/VerifyEmailBanner";
import {
  EXPERIENCE_LABEL,
  EXPERIENCE_LEVELS,
  WORK_MODE_LABEL,
  type ExperienceLevel,
  type WorkMode,
} from "@/lib/jobs/classify";

type AlertRow = {
  id: string;
  summary: string;
  frequency: "daily" | "weekly";
  paused: boolean;
  detail: string;
};
/** What the form starts with: a search the member came from (a job page, or the Search page). */
export type AlertPrefill = {
  q: string;
  place: string;
  country: string;
  remote: boolean;
  experience: string[];
  mode: string[];
  salary: string[];
  by: string;
};

const FIELD =
  "mt-1 w-full rounded-full border border-[#c9c2b0] bg-white px-4 py-2.5 text-[13px] min-h-11";
const btn =
  "min-h-11 md:min-h-9 px-3 rounded-full text-xs font-bold border border-[#c9c2b0] bg-white hover:border-ink";

/** What a prefilled search carries that the form has no field for, in words, so the member can see what will be saved. */
function alsoApplies(p: AlertPrefill, countryLabel: string): string {
  return [
    p.country ? countryLabel : "",
    p.remote ? "remote" : "",
    p.mode
      .map((m) => WORK_MODE_LABEL[m as WorkMode]?.toLowerCase() ?? m)
      .join(" or "),
    p.salary.length ? "a pay band" : "",
    p.by === "company"
      ? "company sites only"
      : p.by === "other"
        ? "other sources only"
        : "",
    p.experience.length > 1
      ? `${p.experience.map((e) => EXPERIENCE_LABEL[e as ExperienceLevel]?.toLowerCase() ?? e).join(" or ")} experience`
      : "",
  ]
    .filter(Boolean)
    .join(", ");
}

/** Your alerts first, then the New alert form. Everything goes through /api/jobs/alerts. */
export function AlertsManager(props: {
  initial: AlertRow[];
  limit: number | null;
  emailVerified: boolean;
  /** The time zone saved for this member; the browser's is saved when it differs, so alerts arrive at 10:30 their time. */
  savedTimeZone: string | null;
  prefill: AlertPrefill;
  countryLabel: string;
}) {
  const router = useRouter();
  useEffect(() => {
    try {
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (zone && zone !== props.savedTimeZone) {
        void fetch("/api/jobs/alerts/time-zone", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ timeZone: zone }),
        }).catch(() => {});
      }
    } catch {
      /* no time zone from this browser: the member keeps India time */
    }
  }, [props.savedTimeZone]);
  const [alerts, setAlerts] = useState<AlertRow[]>(props.initial);
  const [form, setForm] = useState({
    ...props.prefill,
    frequency: "daily" as "daily" | "weekly",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; upgrade: boolean } | null>(
    null,
  );
  // One experience level has a field of its own; a search that carries several keeps them and says so under the form.
  const several = form.experience.length > 1;
  const extra = alsoApplies(form, props.countryLabel);

  async function call(method: string, body: unknown) {
    const res = await fetch("/api/jobs/alerts", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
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
        setError({
          text: data.error ?? "We couldn't save the alert.",
          upgrade: Boolean(data.upgradeRequired),
        });
      } else {
        const a = data.alert;
        setAlerts((cur) => [
          ...cur,
          {
            id: a.id,
            summary: a.summary,
            frequency: a.frequency,
            paused: a.paused,
            detail: "Saved just now",
          },
        ]);
        router.refresh(); // the counts card on the left comes from the server
        setForm({
          q: "",
          place: "",
          country: "",
          remote: false,
          experience: [],
          mode: [],
          salary: [],
          by: "",
          frequency: form.frequency,
        });
      }
    } catch {
      setError({
        text: "Couldn't reach the server. Try again.",
        upgrade: false,
      });
    }
    setBusy(false);
  }

  async function patch(
    id: string,
    change: { paused?: boolean; frequency?: "daily" | "weekly" },
  ) {
    setError(null);
    try {
      const { res, data } = await call("PATCH", { id, ...change });
      if (!res.ok)
        return setError({
          text: data.error ?? "We couldn't change the alert.",
          upgrade: false,
        });
      // The count was for the old window, so it goes until the page is loaded again.
      setAlerts((cur) =>
        cur.map((a) =>
          a.id === id
            ? {
                ...a,
                frequency: data.alert.frequency,
                paused: data.alert.paused,
                detail: data.alert.frequency === a.frequency ? a.detail : "",
              }
            : a,
        ),
      );
      router.refresh();
    } catch {
      setError({
        text: "Couldn't reach the server. Try again.",
        upgrade: false,
      });
    }
  }

  async function remove(id: string) {
    setError(null);
    try {
      const { res, data } = await call("DELETE", { id });
      if (!res.ok)
        return setError({
          text: data.error ?? "We couldn't delete the alert.",
          upgrade: false,
        });
      setAlerts((cur) => cur.filter((a) => a.id !== id));
      router.refresh();
    } catch {
      setError({
        text: "Couldn't reach the server. Try again.",
        upgrade: false,
      });
    }
  }

  return (
    <div className="grid gap-4">
      {!props.emailVerified && (
        <div>
          <p className="mb-2 text-slate">
            Alerts are sent to your email, so please verify it first.
          </p>
          <VerifyEmailBanner />
        </div>
      )}

      <section
        aria-labelledby="your-alerts-h"
        className="bg-white border border-rule rounded-2xl px-4 sm:px-[18px] py-2"
      >
        <h2 id="your-alerts-h" className="sr-only">
          Your alerts
        </h2>
        {alerts.length === 0 ? (
          <p className="py-4 text-slate">
            You have no alerts yet. Save one below.
          </p>
        ) : (
          <ul>
            {alerts.map((a) => (
              <li
                key={a.id}
                className="py-3.5 border-t border-[#f0ebdd] first:border-t-0"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-brand font-bold text-base leading-tight break-words">
                      {a.summary}
                    </h3>
                    <p className="mt-0.5 text-[13px] text-ink-soft">
                      {a.paused ? "Paused" : a.detail}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 text-[11px] font-bold rounded-full px-2.5 py-1 ${a.paused ? "bg-sand text-ink-soft" : "bg-brand-blue-soft text-brand-blue"}`}
                  >
                    {a.frequency === "daily" ? "Daily" : "Weekly"}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    aria-label={`Make this alert ${a.frequency === "daily" ? "weekly" : "daily"}: ${a.summary}`}
                    onClick={() =>
                      patch(a.id, {
                        frequency: a.frequency === "daily" ? "weekly" : "daily",
                      })
                    }
                    className={btn}
                  >
                    Make {a.frequency === "daily" ? "weekly" : "daily"}
                  </button>
                  <button
                    type="button"
                    aria-label={`${a.paused ? "Resume" : "Pause"} alert: ${a.summary}`}
                    onClick={() => patch(a.id, { paused: !a.paused })}
                    className={btn}
                  >
                    {a.paused ? "Resume" : "Pause"}
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete alert: ${a.summary}`}
                    onClick={() => remove(a.id)}
                    className={btn}
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {props.limit !== null && alerts.length > 0 && (
          <p className="border-t border-[#f0ebdd] py-3 text-xs text-ink-soft">
            {alerts.length} of {props.limit} alerts used.
          </p>
        )}
      </section>

      <form
        onSubmit={create}
        className="bg-white border border-rule rounded-2xl p-4 sm:p-[18px] grid gap-3 sm:grid-cols-2"
        aria-label="New alert"
      >
        <h2 className="font-brand font-bold text-lg sm:col-span-2">
          New alert
        </h2>
        <label className="block text-xs font-bold sm:col-span-2">
          Job title or skill
          <input
            value={form.q}
            onChange={(e) => setForm({ ...form, q: e.target.value })}
            maxLength={100}
            placeholder="e.g. data analyst"
            className={FIELD}
          />
        </label>
        <label className="block text-xs font-bold">
          City
          <input
            value={form.place}
            onChange={(e) => setForm({ ...form, place: e.target.value })}
            maxLength={80}
            placeholder="e.g. Pune"
            className={FIELD}
          />
        </label>
        <label className="block text-xs font-bold">
          Experience
          <select
            value={several ? "several" : (form.experience[0] ?? "")}
            onChange={(e) =>
              setForm({
                ...form,
                experience:
                  e.target.value && e.target.value !== "several"
                    ? [e.target.value]
                    : e.target.value === "several"
                      ? form.experience
                      : [],
              })
            }
            className={FIELD}
          >
            <option value="">Any experience</option>
            {several && <option value="several">Several levels</option>}
            {EXPERIENCE_LEVELS.map((l: ExperienceLevel) => (
              <option key={l} value={l}>
                {EXPERIENCE_LABEL[l]}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-bold">
          How often
          <select
            value={form.frequency}
            onChange={(e) =>
              setForm({
                ...form,
                frequency: e.target.value === "weekly" ? "weekly" : "daily",
              })
            }
            className={FIELD}
          >
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
          </select>
        </label>
        {extra && (
          <p className="text-xs text-ink-soft sm:col-span-2">
            Also saved from your search: {extra}.{" "}
            <button
              type="button"
              onClick={() =>
                setForm({
                  ...form,
                  country: "",
                  remote: false,
                  mode: [],
                  salary: [],
                  by: "",
                  experience: several ? [] : form.experience,
                })
              }
              className="font-bold text-brand-blue underline"
            >
              Don&apos;t include these
            </button>
          </p>
        )}
        <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={busy || !props.emailVerified}
            className="rounded-full bg-gold px-5 min-h-11 md:min-h-10 text-[13px] font-bold disabled:opacity-60"
          >
            {busy ? "Saving…" : "Save alert"}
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
        <p className="text-xs text-ink-soft sm:col-span-2">
          Alerts are sent to your verified email.
        </p>
      </form>
    </div>
  );
}
