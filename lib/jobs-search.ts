import pool, { ensureSchema } from "./db";
import { SITEMAP_CHUNK } from "./jobs/sitemap-config";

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

/** The newest listed jobs for a filter, `limit` rows, without the total count: what the home feeds need. */
export async function listNewest(f: Omit<JobFilters, "page">, limit: number, now = new Date()): Promise<JobCard[]> {
  await ensureSchema();
  const w = where({ ...f, page: 1 }, now);
  const r = await pool.query(
    `SELECT j.id, j.slug, j.title, j.company_name, j.location_text, j.country_code, j.remote, j.source, j.apply_url, j.first_seen_at
     FROM jobs j WHERE ${w.sql} ORDER BY j.first_seen_at DESC, j.id LIMIT ${Math.max(1, Math.floor(limit))}`,
    w.params
  );
  return r.rows.map((x) => ({
    id: x.id,
    slug: x.slug,
    title: x.title,
    companyName: x.company_name,
    locationText: x.location_text,
    countryCode: x.country_code,
    remote: x.remote,
    source: x.source,
    applyUrl: x.apply_url,
    firstSeenAt: x.first_seen_at,
  }));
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

/**
 * Listed jobs that match a saved search and were first seen after `since` (for job alerts): the best matches first,
 * then the newest, at most `limit`, plus how many matched in all. Same listing rules as the search page, so an alert
 * never mentions a job the page would not show.
 */
export async function newJobsSince(
  f: Omit<JobFilters, "page">,
  since: Date,
  limit: number,
  now = new Date()
): Promise<{ jobs: JobCard[]; total: number }> {
  await ensureSchema();
  const w = where({ ...f, page: 1 }, now);
  const sinceIdx = w.params.push(since);
  // Both ends are bounded: a job first seen after this run's clock belongs to the next email, never to both.
  const untilIdx = w.params.push(now);
  const sql = `${w.sql} AND j.first_seen_at > $${sinceIdx} AND j.first_seen_at <= $${untilIdx}`;
  const order = w.qIndex
    ? `ts_rank(j.search, websearch_to_tsquery('simple', $${w.qIndex})) DESC, j.first_seen_at DESC, j.id`
    : "j.first_seen_at DESC, j.id";
  const [list, count] = await Promise.all([
    pool.query(
      `SELECT j.id, j.slug, j.title, j.company_name, j.location_text, j.country_code, j.remote, j.source, j.apply_url, j.first_seen_at
       FROM jobs j WHERE ${sql} ORDER BY ${order} LIMIT ${Math.max(1, Math.floor(limit))}`,
      w.params
    ),
    pool.query(`SELECT count(*)::int AS n FROM jobs j WHERE ${sql}`, w.params),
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

// ---------- one job, similar jobs, sitemap ----------

export type JobDetail = JobCard & {
  status: "active" | "expired" | "removed" | "hidden";
  expiresAt: Date;
  display: "full" | "excerpt";
  descriptionText: string | null;
  /** Slug of the earliest listed copy of this job when this row is a later copy of it; else null. */
  canonicalSlug: string | null;
};

/** The job behind a slug in any state; the page decides what to show. Null when there is no such job. */
export async function getJobBySlug(slug: string, now = new Date()): Promise<JobDetail | null> {
  await ensureSchema();
  const r = await pool.query(
    `SELECT j.id, j.slug, j.title, j.company_name, j.location_text, j.country_code, j.remote, j.source, j.apply_url,
            j.first_seen_at, j.status, j.expires_at, j.display, j.description_text,
            (SELECT d.slug FROM jobs d
              WHERE j.dedupe_key IS NOT NULL AND d.dedupe_key = j.dedupe_key AND d.id <> j.id
                AND d.status = 'active' AND d.expires_at > $2
                AND (d.first_seen_at, d.id) < (j.first_seen_at, j.id)
              ORDER BY d.first_seen_at, d.id LIMIT 1) AS canonical_slug
     FROM jobs j WHERE j.slug = $1`,
    [slug, now]
  );
  const x = r.rows[0];
  if (!x) return null;
  return {
    id: x.id,
    slug: x.slug,
    title: x.title,
    companyName: x.company_name,
    locationText: x.location_text,
    countryCode: x.country_code,
    remote: x.remote,
    source: x.source,
    applyUrl: x.apply_url,
    firstSeenAt: x.first_seen_at,
    status: x.status,
    expiresAt: x.expires_at,
    display: x.display,
    descriptionText: x.description_text,
    canonicalSlug: x.canonical_slug,
  };
}

/** Listed jobs that share words with this job's title, for the closed-job page. */
export async function similarJobs(job: Pick<JobCard, "id" | "title">, limit = 6, now = new Date()): Promise<JobCard[]> {
  const words = [...new Set(job.title.toLowerCase().match(/[a-z0-9+#.]{3,}/g) ?? [])].slice(0, 5);
  if (!words.length) return [];
  const { jobs } = await searchJobs(
    { q: words.join(" or "), place: "", remote: false, country: "", page: 1 },
    now
  );
  return jobs.filter((j) => j.id !== job.id).slice(0, limit);
}

/** Slugs of listed jobs (one copy of each), newest first, for one sitemap file. */
export async function sitemapSlugs(chunk: number, now = new Date()): Promise<string[]> {
  await ensureSchema();
  const w = where({ q: "", place: "", remote: false, country: "", page: 1 }, now);
  const r = await pool.query(
    `SELECT j.slug FROM jobs j WHERE ${w.sql} ORDER BY j.first_seen_at DESC, j.id LIMIT ${SITEMAP_CHUNK} OFFSET ${chunk * SITEMAP_CHUNK}`,
    w.params
  );
  return r.rows.map((x) => x.slug as string);
}
