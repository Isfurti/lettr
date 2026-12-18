"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SlidersHorizontal, X } from "lucide-react";
import {
  INDIA_CITIES,
  LEVEL_GROUPS,
  SALARY_BANDS,
  draftCount,
  draftFromParams,
  draftToParams,
  type FilterDraft,
} from "@/lib/jobs-filter-model";
import {
  EXPERIENCE_LABEL,
  EXPERIENCE_LEVELS,
  JOB_TYPE_LABEL,
  JOB_TYPES,
  WORK_MODE_LABEL,
  WORK_MODES,
} from "@/lib/jobs/classify";

const toggle = (list: string[], v: string) =>
  list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

function Group({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  // The rule is on a wrapper, not the fieldset: a fieldset's own border runs through its legend.
  return (
    <div className="border-t border-[#f0ebdd] first:border-t-0 py-3 first:pt-0">
      <fieldset className="m-0 min-w-0 border-0 p-0">
        <legend className="mb-1.5 p-0 text-xs font-bold uppercase tracking-[0.08em] text-ink-soft">
          {title}
        </legend>
        <div className="grid gap-0.5">{children}</div>
      </fieldset>
    </div>
  );
}

/** One choice. A real checkbox or radio, so a phone's own controls, labels and screen readers all work. */
function Choice({
  type,
  name,
  label,
  checked,
  onChange,
}: {
  type: "checkbox" | "radio";
  name: string;
  label: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <label className="flex items-center gap-3 min-h-11 text-[15px] cursor-pointer">
      <input
        type={type}
        name={name}
        checked={checked}
        onChange={onChange}
        className="h-5 w-5 shrink-0 accent-[#041632]"
      />
      <span className={checked ? "font-bold" : ""}>{label}</span>
    </label>
  );
}

const field =
  "rounded-lg border border-[#c9c2b0] px-3 min-h-11 bg-white text-[15px] w-full";

/**
 * The groups of the sheet, for a USA search or the India/general search. Pure: it draws a draft and reports changes, so what it
 * shows can be checked without a browser. Pay and the job type are for the USA, and the pay bands (rupees) for India, as on the
 * desktop panel.
 */
export function SheetBody({
  draft,
  onChange,
  countries,
  cities,
}: {
  draft: FilterDraft;
  onChange: (next: FilterDraft) => void;
  countries: { code: string; label: string }[];
  cities: string[];
}) {
  const id = useId();
  const set = (patch: Partial<FilterDraft>) => onChange({ ...draft, ...patch });
  const usa = draft.country === "US";
  const remoteOn = draft.remote || draft.mode.includes("remote");
  const posted = (
    <Group title="Date posted">
      {[
        { v: "1", l: "Last 24 hours" },
        { v: "7", l: "Last 7 days" },
        { v: "", l: "Any time" },
      ].map((o) => (
        <Choice
          key={o.l}
          type="radio"
          name={`${id}-posted`}
          label={o.l}
          checked={draft.posted === o.v}
          onChange={() => set({ posted: o.v })}
        />
      ))}
    </Group>
  );
  const country = countries.length > 1 && (
    <Group title="Country">
      <Choice
        type="radio"
        name={`${id}-country`}
        label="All countries"
        checked={draft.country === ""}
        onChange={() => set({ country: "" })}
      />
      {countries.map((c) => (
        <Choice
          key={c.code}
          type="radio"
          name={`${id}-country`}
          label={c.label}
          checked={draft.country === c.code}
          onChange={() => set({ country: c.code })}
        />
      ))}
    </Group>
  );

  if (usa) {
    return (
      <>
        {country}
        <Group title="Location">
          <label className="grid gap-1 text-[13px] mb-1">
            <span className="text-ink-soft">City or state</span>
            <input
              value={draft.place}
              onChange={(e) => set({ place: e.target.value })}
              maxLength={80}
              placeholder="City or state"
              className={field}
            />
          </label>
          <Choice
            type="checkbox"
            name={`${id}-remote`}
            label="Remote only"
            checked={remoteOn}
            onChange={() =>
              set({
                remote: !remoteOn,
                mode: draft.mode.filter((m) => m !== "remote"),
              })
            }
          />
        </Group>
        <Group title="Pay (US$ a year)">
          <div className="grid grid-cols-2 gap-3">
            <label className="grid gap-1 text-[13px]">
              <span className="text-ink-soft">Minimum salary</span>
              <input
                value={draft.payMin}
                onChange={(e) =>
                  set({ payMin: e.target.value.replace(/\D/g, "").slice(0, 8) })
                }
                inputMode="numeric"
                placeholder="e.g. 60000"
                className={field}
              />
            </label>
            <label className="grid gap-1 text-[13px]">
              <span className="text-ink-soft">Maximum salary</span>
              <input
                value={draft.payMax}
                onChange={(e) =>
                  set({ payMax: e.target.value.replace(/\D/g, "").slice(0, 8) })
                }
                inputMode="numeric"
                placeholder="e.g. 120000"
                className={field}
              />
            </label>
          </div>
          <p className="mt-2 text-xs text-ink-soft">
            Only jobs that show a yearly pay in US dollars are included.
          </p>
        </Group>
        {posted}
        {(draft.mode.some((m) => m !== "remote") || draft.by) && (
          // The USA design has no Work mode or Posted by. If the address already carries one, it is shown so it can be taken off.
          <>
            <Group title="Work mode">
              {WORK_MODES.filter((m) => m !== "remote").map((m) => (
                <Choice
                  key={m}
                  type="checkbox"
                  name={`${id}-mode`}
                  label={WORK_MODE_LABEL[m]}
                  checked={draft.mode.includes(m)}
                  onChange={() => set({ mode: toggle(draft.mode, m) })}
                />
              ))}
            </Group>
            <Group title="Posted by">
              <Choice
                type="checkbox"
                name={`${id}-by-company`}
                label="Company site"
                checked={draft.by === "company"}
                onChange={() =>
                  set({ by: draft.by === "company" ? "" : "company" })
                }
              />
              <Choice
                type="checkbox"
                name={`${id}-by-other`}
                label="Other sources"
                checked={draft.by === "other"}
                onChange={() =>
                  set({ by: draft.by === "other" ? "" : "other" })
                }
              />
            </Group>
          </>
        )}
        <Group title="Job type">
          {JOB_TYPES.map((t) => (
            <Choice
              key={t}
              type="checkbox"
              name={`${id}-type`}
              label={JOB_TYPE_LABEL[t]}
              checked={draft.type.includes(t)}
              onChange={() => set({ type: toggle(draft.type, t) })}
            />
          ))}
        </Group>
        <Group title="Experience level">
          {LEVEL_GROUPS.map((g) => {
            const on = g.levels.some((l) => draft.experience.includes(l));
            return (
              <Choice
                key={g.id}
                type="checkbox"
                name={`${id}-level`}
                label={g.label}
                checked={on}
                onChange={() =>
                  set({
                    experience: on
                      ? draft.experience.filter(
                          (l) => !(g.levels as string[]).includes(l),
                        )
                      : [...new Set([...draft.experience, ...g.levels])],
                  })
                }
              />
            );
          })}
        </Group>
      </>
    );
  }

  const cityList = cities.length ? cities : [...INDIA_CITIES];
  return (
    <>
      {posted}
      {country}
      <Group title="City">
        <Choice
          type="radio"
          name={`${id}-city`}
          label="Any city"
          checked={draft.place === ""}
          onChange={() => set({ place: "" })}
        />
        {cityList.map((c) => (
          <Choice
            key={c}
            type="radio"
            name={`${id}-city`}
            label={c}
            checked={draft.place.toLowerCase() === c.toLowerCase()}
            onChange={() => set({ place: c })}
          />
        ))}
      </Group>
      <Group title="Work mode">
        {WORK_MODES.map((m) => {
          const on = m === "remote" ? remoteOn : draft.mode.includes(m);
          return (
            <Choice
              key={m}
              type="checkbox"
              name={`${id}-mode`}
              label={WORK_MODE_LABEL[m]}
              checked={on}
              onChange={() =>
                set(
                  m === "remote" && on
                    ? {
                        mode: draft.mode.filter((x) => x !== "remote"),
                        remote: false,
                      }
                    : { mode: toggle(draft.mode, m) },
                )
              }
            />
          );
        })}
      </Group>
      <Group title="Experience">
        {EXPERIENCE_LEVELS.map((e) => (
          <Choice
            key={e}
            type="checkbox"
            name={`${id}-exp`}
            label={EXPERIENCE_LABEL[e]}
            checked={draft.experience.includes(e)}
            onChange={() => set({ experience: toggle(draft.experience, e) })}
          />
        ))}
      </Group>
      {draft.country === "IN" && (
        <Group title="Salary (LPA)">
          {SALARY_BANDS.map((b) => (
            <Choice
              key={b.id}
              type="checkbox"
              name={`${id}-salary`}
              label={b.label}
              checked={draft.salary.includes(b.id)}
              onChange={() => set({ salary: toggle(draft.salary, b.id) })}
            />
          ))}
        </Group>
      )}
      <Group title="Posted by">
        <Choice
          type="checkbox"
          name={`${id}-by-company`}
          label="Company site"
          checked={draft.by === "company"}
          onChange={() => set({ by: draft.by === "company" ? "" : "company" })}
        />
        <Choice
          type="checkbox"
          name={`${id}-by-other`}
          label="Other sources"
          checked={draft.by === "other"}
          onChange={() => set({ by: draft.by === "other" ? "" : "other" })}
        />
      </Group>
    </>
  );
}

/** "Show 1,248 jobs", or "Show jobs" while the number is not known. */
export function showLabel(count: number | null): string {
  return count === null
    ? "Show jobs"
    : `Show ${count.toLocaleString("en-US")} ${count === 1 ? "job" : "jobs"}`;
}

/**
 * The Filters button and bottom sheet for a phone. Choices are held in the sheet and the search runs once, on "Show N jobs", so
 * the list does not reload at every tap; the number on the button is asked from /api/jobs/count as the choices change. It is a
 * native <dialog>, which keeps the keyboard inside, closes on Escape and returns focus to the button. `query` is the current
 * address's query, so the keywords and sort the person already has are kept.
 */
export function FilterSheet({
  query,
  total,
  countries,
  cities,
}: {
  query: string;
  total: number;
  countries: { code: string; label: string }[];
  cities: string[];
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<FilterDraft>(() =>
    draftFromParams(new URLSearchParams(query)),
  );
  // The last number the server gave, and for which choices. A number for other choices is never shown.
  const [fetched, setFetched] = useState<{ qs: string; n: number } | null>(
    null,
  );
  const applied = draftCount(draftFromParams(new URLSearchParams(query)));
  const titleId = useId();

  // Each time the sheet opens it starts from the page's current filters, so a closed sheet never keeps choices that were not applied.
  function openSheet() {
    setDraft(draftFromParams(new URLSearchParams(query)));
    setOpen(true);
  }
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  const qs = draftToParams(draft).toString();
  const base = draftToParams(
    draftFromParams(new URLSearchParams(query)),
  ).toString();
  useEffect(() => {
    if (!open || qs === base) return;
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/jobs/count?${qs}`, { signal: ctl.signal });
        if (!r.ok) throw new Error("count failed");
        const body = (await r.json()) as { count?: number };
        if (typeof body.count === "number") setFetched({ qs, n: body.count });
      } catch {
        // No number: the button says "Show jobs" and still works.
      }
    }, 250);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [qs, base, open]);
  // Nothing changed yet: the page's own number is right. Otherwise the number must be for exactly these choices.
  const count = qs === base ? total : fetched?.qs === qs ? fetched.n : null;

  function show() {
    setOpen(false);
    router.push(qs ? `/jobs?${qs}` : "/jobs");
  }

  return (
    <div className="lg:hidden [@media(scripting:none)]:hidden">
      <button
        type="button"
        onClick={openSheet}
        aria-haspopup="dialog"
        className="w-full flex items-center justify-between rounded-full border border-[#c9c2b0] bg-white px-4 min-h-11 text-[13px] font-bold"
      >
        <span className="inline-flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
          Filters{applied > 0 ? ` (${applied})` : ""}
        </span>
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === dialog.current) setOpen(false);
        }}
        className="m-0 mt-auto w-full max-w-none max-h-[88dvh] rounded-t-2xl bg-white p-0 text-ink backdrop:bg-ink/50"
      >
        {open && (
          <div className="flex max-h-[88dvh] flex-col">
            <div className="flex items-center justify-between px-4 pt-4 pb-2">
              <h2 id={titleId} className="font-brand font-extrabold text-xl">
                Filters
              </h2>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close filters"
                className="grid h-11 w-11 place-items-center rounded-full"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
              <SheetBody
                draft={draft}
                onChange={setDraft}
                countries={countries}
                cities={cities}
              />
            </div>
            <div className="flex items-center gap-3 border-t border-rule px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <button
                type="button"
                onClick={() =>
                  setDraft({
                    ...draftFromParams(new URLSearchParams()),
                    q: draft.q,
                    sort: draft.sort,
                  })
                }
                className="min-h-11 px-3 text-[15px] font-bold underline"
              >
                Clear all
              </button>
              <button
                type="button"
                onClick={show}
                className="min-h-12 flex-1 rounded-full bg-gold px-5 text-[15px] font-extrabold text-ink"
              >
                {showLabel(count)}
              </button>
              <p className="sr-only" role="status">
                {count === null
                  ? ""
                  : `${count.toLocaleString("en-US")} jobs match`}
              </p>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
