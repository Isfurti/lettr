/** Small helpers so a reader never trusts the shape of a feed it does not control. */
export type Json = Record<string, unknown>;

export function obj(x: unknown): Json {
  return x && typeof x === "object" && !Array.isArray(x) ? (x as Json) : {};
}
export function arr(x: unknown): unknown[] {
  return Array.isArray(x) ? x : [];
}
export function str(x: unknown): string {
  return typeof x === "string" ? x : typeof x === "number" ? String(x) : "";
}
export function num(x: unknown): number | null {
  const n = typeof x === "number" ? x : typeof x === "string" && x.trim() !== "" ? Number(x) : NaN;
  return Number.isFinite(n) ? n : null;
}
/** "acme-corp" -> "Acme Corp", for sources whose feed does not name the company. */
export function titleCase(slug: string): string {
  return slug.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).trim();
}
/** Yearly figure from a pay period, so salary ranges compare. Unknown periods return null. */
export function annualise(amount: number | null, period: string | null | undefined): number | null {
  if (amount == null) return null;
  const p = (period ?? "").toLowerCase();
  if (p === "year" || p === "yearly" || p === "annual" || p === "per year" || p === "pa" || p === "") return amount;
  if (p === "month" || p === "monthly") return amount * 12;
  if (p === "hour" || p === "hourly") return amount * 2080;
  return null;
}
