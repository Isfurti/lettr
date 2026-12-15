import pool, { ensureSchema } from "./db";

/**
 * Read side of the job feed: what /jobs shows. Writes live in lib/jobs-db.ts.
 * A job is listed when it is active and not past expires_at. Two copies of one
 * job (same dedupe_key) show once: the earliest listed one.
 */

export const PAGE_SIZE = 20;
export const MAX_PAGE = 50;
const MAX_Q = 100;
const MAX_PLACE = 80;

export type JobFilters = { q: string; place: string; remote: boolean; country: string; page: number };

export type JobCard = {
  id: string;
  slug: string;
  title: string;
  companyName: string;
  locationText: string | null;
  countryCode: string | null;
  remote: boolean;
  source: string;
  applyUrl: string;
  firstSeenAt: Date;
};

type Raw = Record<string, string | string[] | undefined>;

function one(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v) ?? "";
}

/** Turns the address bar into safe filters. Anything odd is dropped, never an error. */
export function parseFilters(raw: Raw): JobFilters {
  const clean = (s: string, max: number) => s.replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  const country = one(raw.country).trim().toUpperCase();
  const page = Number.parseInt(one(raw.page), 10);
  return {
    q: clean(one(raw.q), MAX_Q),
    place: clean(one(raw.place), MAX_PLACE),
    remote: one(raw.remote) === "1",
    country: /^[A-Z]{2}$/.test(country) ? country : "",
    page: Number.isFinite(page) ? Math.min(Math.max(page, 1), MAX_PAGE) : 1,
  };
}

/** Same filters, back into an address, for the pager and the form. */
export function filtersToQuery(f: Partial<JobFilters>, page?: number): string {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.place) p.set("place", f.place);
  if (f.country) p.set("country", f.country);
  if (f.remote) p.set("remote", "1");
  if (page && page > 1) p.set("page", String(page));
  const s = p.toString();
  return s ? `?${s}` : "";
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function where(f: JobFilters, now: Date): { sql: string; params: unknown[]; qIndex: number | null } {
  const params: unknown[] = [now];
  const parts = [
    "j.status = 'active'",
    "j.expires_at > $1",
    // Show only the earliest listed copy of a job.
    `(j.dedupe_key IS NULL OR NOT EXISTS (
       SELECT 1 FROM jobs d
       WHERE d.dedupe_key = j.dedupe_key AND d.status = 'active' AND d.expires_at > $1
         AND (d.first_seen_at, d.id) < (j.first_seen_at, j.id)))`,
  ];
  let qIndex: number | null = null;
  if (f.q) {
    params.push(f.q);
    qIndex = params.length;
    parts.push(`j.search @@ websearch_to_tsquery('simple', $${qIndex})`);
  }
  if (f.place) {
    params.push(`%${escapeLike(f.place)}%`);
    parts.push(`j.location_text ILIKE $${params.length}`);
  }
  if (f.country) {
    params.push(f.country);
    parts.push(`j.country_code = $${params.length}`);
  }
  if (f.remote) parts.push("j.remote = true");
  return { sql: parts.join(" AND "), params, qIndex };
}

export async function searchJobs(f: JobFilters, now = new Date()): Promise<{ jobs: JobCard[]; total: number }> {
  await ensureSchema();
  const w = where(f, now);
  const order = w.qIndex
    ? `ts_rank(j.search, websearch_to_tsquery('simple', $${w.qIndex})) DESC, j.first_seen_at DESC, j.id`
    : "j.first_seen_at DESC, j.id";
  const [list, count] = await Promise.all([
    pool.query(
      `SELECT j.id, j.slug, j.title, j.company_name, j.location_text, j.country_code, j.remote, j.source, j.apply_url, j.first_seen_at
       FROM jobs j WHERE ${w.sql} ORDER BY ${order} LIMIT ${PAGE_SIZE} OFFSET ${(f.page - 1) * PAGE_SIZE}`,
      w.params
    ),
    pool.query(`SELECT count(*)::int AS n FROM jobs j WHERE ${w.sql}`, w.params),
  ]);
  return {
    total: count.rows[0].n,
    jobs: list.rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      title: r.title,
      companyName: r.company_name,
      locationText: r.location_text,
      countryCode: r.country_code,
      remote: r.remote,
      source: r.source,
      applyUrl: r.apply_url,
      firstSeenAt: r.first_seen_at,
    })),
  };
}

/** Countries that have at least one listed job, for the country filter. */
export async function countriesWithJobs(now = new Date()): Promise<string[]> {
  await ensureSchema();
  const r = await pool.query(
    `SELECT country_code FROM jobs WHERE status = 'active' AND expires_at > $1 AND country_code IS NOT NULL
     GROUP BY country_code ORDER BY count(*) DESC, country_code LIMIT 60`,
    [now]
  );
  return r.rows.map((x) => x.country_code as string);
}
