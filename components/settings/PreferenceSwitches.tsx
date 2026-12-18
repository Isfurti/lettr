"use client";

import { useState } from "react";
import { SectionIcon, type SectionIconName } from "@/components/settings/SectionIcon";

function Row({
  id,
  icon,
  title,
  text,
  on,
  busy,
  onToggle,
}: {
  id: string;
  icon: SectionIconName;
  title: string;
  text: string;
  on: boolean;
  busy: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-4 border-t border-rule first:border-t-0 first:pt-0">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-blue-soft text-brand-blue">
          <SectionIcon name={icon} className="w-4 h-4" />
        </span>
        <div>
          <p id={`${id}-label`} className="font-bold">
            {title}
          </p>
          <p id={`${id}-text`} className="text-sm text-ink-soft mt-0.5">
            {text}
          </p>
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-text`}
        disabled={busy}
        onClick={onToggle}
        className={`relative shrink-0 w-12 h-7 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 disabled:opacity-60 ${on ? "bg-brand-blue" : "bg-rule"}`}
      >
        <span
          className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : ""}`}
        />
        <span className="sr-only">{on ? "On" : "Off"}</span>
      </button>
    </div>
  );
}

/** Settings → Email and alerts: Job alerts (all alert emails) and Suggested jobs. */
export function PreferenceSwitches({
  jobAlertsOn: a0,
  suggestedJobsOn: s0,
}: {
  jobAlertsOn: boolean;
  suggestedJobsOn: boolean;
}) {
  const [alerts, setAlerts] = useState(a0);
  const [suggested, setSuggested] = useState(s0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function change(
    body: { jobAlerts?: boolean; suggestedJobs?: boolean },
    apply: () => void,
  ) {
    setBusy(true);
    setErr("");
    const res = await fetch("/api/settings/preferences", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      setErr("We couldn't change that. Please try again.");
      return;
    }
    apply();
  }

  return (
    <section
      id="alerts"
      aria-labelledby="settings-alerts"
      className="bg-white border border-rule rounded-2xl p-5 sm:p-6 scroll-mt-4"
    >
      <h2
        id="settings-alerts"
        className="font-brand font-extrabold text-xl mb-4 inline-flex items-center gap-2.5"
      >
        <SectionIcon name="alerts" />
        Email and alerts
      </h2>
      <Row
        id="sw-alerts"
        icon="jobAlerts"
        title="Job alerts"
        text="Off stops every alert email. Your saved alerts are kept, and nothing that came in meanwhile is sent when you turn this back on."
        on={alerts}
        busy={busy}
        onToggle={() =>
          change({ jobAlerts: !alerts }, () => setAlerts(!alerts))
        }
      />
      <Row
        id="sw-suggested"
        icon="suggestedJobs"
        title="Suggested jobs"
        text="Off stops new suggestions and hides the list. Nothing is deleted; turn it on to see them again."
        on={suggested}
        busy={busy}
        onToggle={() =>
          change({ suggestedJobs: !suggested }, () => setSuggested(!suggested))
        }
      />
      <p role="alert" className="mt-3 font-bold text-red-700 empty:hidden">
        {err}
      </p>
    </section>
  );
}
