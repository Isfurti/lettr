import { filtersToQuery, type JobFilters } from "./jobs-search";

type Plain = Omit<JobFilters, "page" | "excludeFor">;

/** The search with `patch` applied, back on its first page. An undefined value in the patch removes that filter. */
export function searchHref(f: Plain, patch: Partial<Record<keyof Plain, unknown>>): string {
  const next: Record<string, unknown> = { ...f, ...patch };
  for (const k of Object.keys(next)) {
    const v = next[k];
    if (v === undefined || v === "" || v === false || (Array.isArray(v) && v.length === 0)) delete next[k];
  }
  return `/jobs${filtersToQuery(next as Partial<JobFilters>)}`;
}

/** The list with `value` added when it is missing and removed when it is there. */
export function toggled(list: string[] | undefined, value: string): string[] {
  const cur = list ?? [];
  return cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value];
}

/** Everything but the keywords removed: what both "Clear all" links do. */
export function clearFiltersHref(f: Plain): string {
  return searchHref(f, { place: undefined, country: undefined, remote: undefined, mode: undefined, experience: undefined, type: undefined, salary: undefined, payMin: undefined, payMax: undefined, posted: undefined, by: undefined });
}
