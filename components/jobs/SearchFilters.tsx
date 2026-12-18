import Link from "next/link";
import { Check } from "lucide-react";
import { filtersToQuery, type JobFilters } from "@/lib/jobs-search";
import { LEVEL_GROUPS, SALARY_BANDS, levelGroupsOn } from "@/lib/jobs-filter-model";
import { clearFiltersHref, searchHref, toggled } from "@/lib/jobs-filter-links";
import { EXPERIENCE_LABEL, EXPERIENCE_LEVELS, JOB_TYPE_LABEL, JOB_TYPES, WORK_MODE_LABEL, WORK_MODES } from "@/lib/jobs/classify";
import { countryName } from "@/lib/job-feed";

type Plain = Omit<JobFilters, "page" | "excludeFor">;

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="border-t border-[#f0ebdd] first:border-t-0 py-3 first:pt-0">
      <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-ink-soft mb-1.5">{title}</h3>
      <ul className="grid gap-0.5">{children}</ul>
    </section>
  );
}

/** One filter choice: a link that turns it on or off, so the page works without scripts and every state has an address. */
function Option({ href, on, label, count }: { href: string; on: boolean; label: string; count?: number }) {
  return (
    <li>
      <Link
        href={href}
        rel="nofollow"
        className="flex items-center gap-2.5 min-h-11 md:min-h-8 text-[13px] rounded-lg hover:text-brand-blue"
      >
        <span
          aria-hidden="true"
          className={`w-4 h-4 shrink-0 rounded border flex items-center justify-center ${on ? "bg-ink border-ink text-cream" : "border-[#c9c2b0] bg-white"}`}
        >
          {on && <Check className="w-3 h-3" />}
        </span>
        <span className={on ? "font-bold" : ""}>
          {label}
          {on && <span className="sr-only"> (selected)</span>}
        </span>
        {count !== undefined && <span className="ml-auto text-xs text-ink-soft">{count}</span>}
      </Link>
    </li>
  );
}

/**
 * The pay range for a USA search: a minimum and a maximum in dollars a year. It is a plain form, so it works without scripts;
 * everything else already chosen rides along as hidden fields. Only jobs that show a pay of $20,000 a year or more can match.
 */
function PayRange({ f }: { f: Plain }) {
  const rest = new URLSearchParams(filtersToQuery({ ...f, payMin: undefined, payMax: undefined }));
  return (
    <Group title="Pay (US$ a year)">
      <li>
        <form action="/jobs" method="get" className="grid gap-2">
          {[...rest.entries()].map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
          <label className="grid gap-1 text-[13px]">
            <span className="text-ink-soft">Minimum</span>
            <input name="payMin" type="number" inputMode="numeric" min={0} step={1000} defaultValue={f.payMin ?? ""} placeholder="e.g. 60000" className="rounded-lg border border-[#c9c2b0] px-3 min-h-11 md:min-h-9 bg-white" />
          </label>
          <label className="grid gap-1 text-[13px]">
            <span className="text-ink-soft">Maximum</span>
            <input name="payMax" type="number" inputMode="numeric" min={0} step={1000} defaultValue={f.payMax ?? ""} placeholder="e.g. 120000" className="rounded-lg border border-[#c9c2b0] px-3 min-h-11 md:min-h-9 bg-white" />
          </label>
          <p className="text-xs text-ink-soft">Only jobs that show a yearly pay in US dollars are included.</p>
          <button type="submit" className="rounded-full border border-ink px-4 min-h-11 md:min-h-9 text-[13px] font-bold">
            Apply pay range
          </button>
        </form>
      </li>
    </Group>
  );
}

/** How many filters are on, for the phone button. Keywords and place are in the search bar, not here. */
export function activeFilterCount(f: Plain): number {
  return (
    (f.posted ? 1 : 0) +
    (f.country ? 1 : 0) +
    (f.country === "US" ? levelGroupsOn(f.experience ?? []) : (f.experience?.length ?? 0)) +
    (f.type?.length ?? 0) +
    (f.payMin || f.payMax ? 1 : 0) +
    (new Set([...(f.mode ?? []), ...(f.remote ? ["remote"] : [])]).size) +
    (f.salary?.length ?? 0) +
    (f.by ? 1 : 0)
  );
}

/**
 * The Filters column from the design: Date posted, City, Work mode, Experience, Salary (LPA), Posted by, Clear all.
 * Country is added because Lettr lists jobs in more than one. "Posted on Lettr" is left out because employers cannot
 * post here yet. Salary shows only for India, because the bands are rupees.
 */
export function SearchFilters({
  f,
  countries,
  cities,
}: {
  f: Plain;
  countries: string[];
  cities: { city: string; n: number }[];
}) {
  const remoteOn = Boolean(f.remote) || (f.mode ?? []).includes("remote");
  const usa = f.country === "US";
  const anyOn = activeFilterCount(f) > 0 || Boolean(f.place);
  const href = (patch: Partial<Record<keyof Plain, unknown>>) => searchHref(f, patch);
  return (
    <div className="bg-white border border-rule rounded-2xl p-4">
      <Group title="Date posted">
        <Option href={href({ posted: 1 })} on={f.posted === 1} label="Last 24 hours" />
        <Option href={href({ posted: 7 })} on={f.posted === 7} label="Last 7 days" />
        <Option href={href({ posted: undefined })} on={!f.posted} label="Any time" />
      </Group>
      {countries.length > 1 && (
        <Group title="Country">
          {countries.slice(0, 6).map((c) => (
            <Option key={c} href={href({ country: f.country === c ? undefined : c })} on={f.country === c} label={c === "US" ? "USA" : countryName(c)} />
          ))}
        </Group>
      )}
      {cities.length > 0 && (
        <Group title="City">
          {cities.map(({ city, n }) => (
            <Option key={city} href={href({ place: f.place.toLowerCase() === city.toLowerCase() ? undefined : city })} on={f.place.toLowerCase() === city.toLowerCase()} label={city} count={n} />
          ))}
        </Group>
      )}
      <Group title="Work mode">
        {WORK_MODES.map((m) => {
          const on = m === "remote" ? remoteOn : (f.mode ?? []).includes(m);
          const patch =
            m === "remote" && remoteOn
              ? { mode: (f.mode ?? []).filter((x) => x !== "remote"), remote: undefined }
              : { mode: toggled(f.mode, m) };
          return <Option key={m} href={href(patch)} on={on} label={WORK_MODE_LABEL[m]} />;
        })}
      </Group>
      {usa ? (
        <Group title="Experience level">
          {LEVEL_GROUPS.map((g) => {
            const has = f.experience ?? [];
            const on = g.levels.some((l) => has.includes(l));
            const next = on ? has.filter((l) => !(g.levels as string[]).includes(l)) : [...new Set([...has, ...g.levels])];
            return <Option key={g.id} href={href({ experience: next })} on={on} label={g.label} />;
          })}
        </Group>
      ) : (
        <Group title="Experience">
          {EXPERIENCE_LEVELS.map((e) => (
            <Option key={e} href={href({ experience: toggled(f.experience, e) })} on={(f.experience ?? []).includes(e)} label={EXPERIENCE_LABEL[e]} />
          ))}
        </Group>
      )}
      {usa && (
        <Group title="Job type">
          {JOB_TYPES.map((t) => (
            <Option key={t} href={href({ type: toggled(f.type, t) })} on={(f.type ?? []).includes(t)} label={JOB_TYPE_LABEL[t]} />
          ))}
        </Group>
      )}
      {usa && <PayRange f={f} />}
      {f.country === "IN" && (
        <Group title="Salary (LPA)">
          {SALARY_BANDS.map((b) => (
            <Option key={b.id} href={href({ salary: toggled(f.salary, b.id) })} on={(f.salary ?? []).includes(b.id)} label={b.label} />
          ))}
        </Group>
      )}
      <Group title="Posted by">
        <Option href={href({ by: f.by === "company" ? undefined : "company" })} on={f.by === "company"} label="Company site" />
        <Option href={href({ by: f.by === "other" ? undefined : "other" })} on={f.by === "other"} label="Other sources" />
      </Group>
      {anyOn && (
        <p className="pt-3 border-t border-[#f0ebdd]">
          <Link href={clearFiltersHref(f)} rel="nofollow" className="text-[13px] font-bold underline inline-flex items-center min-h-11 md:min-h-0">
            Clear all
          </Link>
        </p>
      )}
    </div>
  );
}
