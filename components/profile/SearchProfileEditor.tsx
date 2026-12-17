"use client";

import { useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";

type Initial = {
  targetTitles: string[];
  skills: string[];
  locations: string[];
  countryCode: string | null;
  remoteOk: boolean;
};

const field =
  "w-full rounded-xl border border-[#c9c2b0] bg-white px-3 py-2.5 text-sm";

/**
 * Edit what Suggested jobs are picked from: job titles, places, country, remote, and which skills to leave out.
 * Skills come from the resume; they can be taken out here but never added by hand.
 */
export function SearchProfileEditor({
  initial,
  countries,
}: {
  initial: Initial;
  countries: { code: string; name: string }[];
}) {
  const [titles, setTitles] = useState(initial.targetTitles.join("\n"));
  const [places, setPlaces] = useState(initial.locations.join("\n"));
  const [country, setCountry] = useState(initial.countryCode ?? "");
  const [remote, setRemote] = useState(initial.remoteOk);
  const [skills, setSkills] = useState(initial.skills);
  const [removed, setRemoved] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  // The member's current country stays in the list even when no job in it is listed right now.
  const options =
    country && !countries.some((c) => c.code === country)
      ? [...countries, { code: country, name: country }]
      : countries;
  const lines = (s: string) =>
    s
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean);

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/search-profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          targetTitles: lines(titles),
          locations: lines(places),
          countryCode: country.trim() ? country.trim().toUpperCase() : null,
          remoteOk: remote,
          removeSkills: removed,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        // Show what the server kept (it drops repeats and keeps at most 10 titles).
        const p = body.profile as Initial | undefined;
        if (p) {
          setTitles(p.targetTitles.join("\n"));
          setPlaces(p.locations.join("\n"));
          setCountry(p.countryCode ?? "");
          setRemote(p.remoteOk);
          setSkills(p.skills);
        }
        setRemoved([]);
        setMsg({
          text: "Saved. Tomorrow's Suggested jobs will use this.",
          ok: true,
        });
      } else {
        setMsg({
          text: body.error ?? "Something went wrong. Try again.",
          ok: false,
        });
      }
    } catch {
      setMsg({ text: "Couldn't reach the server. Try again.", ok: false });
    }
    setBusy(false);
  }

  return (
    <div className="grid gap-4">
      <div className="bg-white border border-rule rounded-2xl p-5 grid gap-4">
        <div>
          <label htmlFor="sp-titles" className="block text-sm font-bold mb-1">
            Job titles you want
          </label>
          <textarea
            id="sp-titles"
            rows={3}
            value={titles}
            onChange={(e) => setTitles(e.target.value)}
            className={field}
          />
          <p className="text-xs text-ink-soft mt-1">One per line.</p>
        </div>
        <div>
          <label htmlFor="sp-places" className="block text-sm font-bold mb-1">
            Places
          </label>
          <textarea
            id="sp-places"
            rows={2}
            value={places}
            onChange={(e) => setPlaces(e.target.value)}
            className={field}
          />
          <p className="text-xs text-ink-soft mt-1">
            One per line, for example a city.
          </p>
        </div>
        <div>
          <label htmlFor="sp-country" className="block text-sm font-bold mb-1">
            Country
          </label>
          <select
            id="sp-country"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            className={`${field} max-w-64`}
          >
            <option value="">Anywhere</option>
            {options.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <label className="flex items-center gap-2 text-sm font-bold">
          <input
            type="checkbox"
            checked={remote}
            onChange={(e) => setRemote(e.target.checked)}
            className="w-4 h-4"
          />
          Include remote jobs
        </label>
      </div>

      <div className="bg-white border border-rule rounded-2xl p-5">
        <h2 className="text-sm font-bold">Skills from your resume</h2>
        <p className="text-xs text-ink-soft mt-1 mb-3">
          Take out a skill and it is never used again. Skills are read from your
          resume, so they cannot be added here.
        </p>
        {skills.length === 0 ? (
          <p className="text-sm text-ink-soft">No skills left.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {skills.map((s) => (
              <li
                key={s}
                className="inline-flex items-center gap-1 rounded-lg bg-brand-blue-soft text-brand-blue text-xs font-bold pl-2.5 pr-1"
              >
                {s}
                <button
                  type="button"
                  aria-label={`Remove ${s}`}
                  onClick={() => {
                    setSkills((l) => l.filter((x) => x !== s));
                    setRemoved((r) => [...r, s]);
                  }}
                  className="w-11 h-11 md:w-8 md:h-8 flex items-center justify-center rounded-md hover:bg-white"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className="rounded-full bg-gold px-6 min-h-11 text-sm font-bold disabled:opacity-60"
        >
          {busy ? "Saving…" : "Save changes"}
        </button>
        <Link href="/home" className="text-sm font-bold underline">
          Back to Home
        </Link>
        {msg && (
          <p
            role="status"
            className={`text-sm ${msg.ok ? "text-ink" : "text-red-700"}`}
          >
            {msg.text}
          </p>
        )}
      </div>
    </div>
  );
}
