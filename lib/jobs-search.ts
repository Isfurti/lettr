import pool, { ensureSchema } from "./db";
import { SITEMAP_CHUNK } from "./jobs/sitemap-config";
import { EXPERIENCE_LEVELS, JOB_TYPES, WORK_MODES } from "./jobs/classify";
import { MAX_PAY, SALARY_BANDS } from "./jobs-filter-model";

export { SALARY_BANDS };
import { PROVIDERS } from "./jobs/sources";

/**
 * Read side of the job feed: what /jobs shows. Writes live in lib/jobs-db.ts.
 * A job is listed when it is active and not past expires_at. Two copies of one
 * job (same dedupe_key) show once: the earliest listed one.
 */

export const PAGE_SIZE = 20;
export const MAX_PAGE = 50;
const MAX_Q = 100;
const MAX_PLACE = 80;

export type JobFilters = {
  q: string;
  place: string;
  remote: boolean;
  country: string;
  page: number;
  /** Only jobs read as one of these experience levels (a job whose text did not say is left out). */
  experience?: string[];
  /** Only jobs read as one of these types: full-time, part-time, contract, internship. */
  type?: string[];
  /** Only jobs read as one of these work modes. */
  mode?: string[];
  /** First seen within this many days: 1 or 7. */
  posted?: 1 | 7;
  /** Pay bands in LPA (rupees, a year): "0-3", "3-6", "6-10", "10-15", "15+" or "none" (not disclosed). */
  salary?: string[];
  /** Pay in US dollars a year, for a USA search: only jobs whose shown pay range reaches `payMin` and starts at or below `payMax`. */
  payMin?: number;
  payMax?: number;
  /** Where the job was read from: a company's own board, or a job site that collects listings. */
  by?: "company" | "other";
  /** "new" orders by date; anything else is best match when there are keywords, newest otherwise. */
  sort?: "new";
  /** Leave out jobs this member hid or already tracked. */
  excludeFor?: string;
};

const SALARY_IDS: string[] = SALARY_BANDS.map((b) => b.id);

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
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
  workMode: string | null;
  experienceLevel: string | null;
  jobType: string | null;
  skillTokens: string[];
};

/** The columns every list of jobs reads, so each list builds the same card. */
const CARD_COLS =
  "j.id, j.slug, j.title, j.company_name, j.location_text, j.country_code, j.remote, j.source, j.apply_url, j.first_seen_at, j.salary_min, j.salary_max, j.currency, j.work_mode, j.experience_level, j.job_type, j.skill_tokens";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toCard(x: any): JobCard {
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
    salaryMin: x.salary_min ?? null,
    salaryMax: x.salary_max ?? null,
    currency: x.currency ?? null,
    workMode: x.work_mode ?? null,
    experienceLevel: x.experience_level ?? null,
    jobType: x.job_type ?? null,
    skillTokens: x.skill_tokens ?? [],
  };
}

type Raw = Record<string, string | string[] | undefined>;

function one(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v) ?? "";
}

/** Turns the address bar into safe filters. Anything odd is dropped, never an error. */
export function parseFilters(raw: Raw): JobFilters {
  const clean = (s: string, max: number) => s.replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  const country = one(raw.country).trim().toUpperCase();
  const page = Number.parseInt(one(raw.page), 10);
  const list = (v: string | string[] | undefined, allowed: readonly string[]) => [
    ...new Set(one(v).split(",").map((x) => x.trim().toLowerCase()).filter((x) => allowed.includes(x))),
  ];
  const experience = list(raw.experience, EXPERIENCE_LEVELS);
  const mode = list(raw.mode, WORK_MODES);
  // Job type is a USA filter (the India search has no such group), so one left in the address after the country changes is dropped.
  const type = country === "US" ? list(raw.type, JOB_TYPES) : [];
  // The bands are rupees a year, so they mean nothing outside India; a salary left in the address after the country changes is dropped.
  const salary = country === "IN" ? list(raw.salary, SALARY_IDS) : [];
  const pay = (v: string | string[] | undefined) => {
    const n = Number.parseInt(one(v), 10);
    return Number.isFinite(n) && n > 0 ? Math.min(n, MAX_PAY) : undefined;
  };
  // Dollars a year mean nothing outside the USA, so a pay range left in the address after the country changes is dropped.
  let payMin = country === "US" ? pay(raw.payMin) : undefined;
  let payMax = country === "US" ? pay(raw.payMax) : undefined;
  if (payMin && payMax && payMin > payMax) [payMin, payMax] = [payMax, payMin];
  const posted = one(raw.posted) === "1" ? 1 : one(raw.posted) === "7" ? 7 : undefined;
  const by = one(raw.by) === "company" || one(raw.by) === "other" ? (one(raw.by) as "company" | "other") : undefined;
  return {
    q: clean(one(raw.q), MAX_Q),
    place: clean(one(raw.place), MAX_PLACE),
    remote: one(raw.remote) === "1",
    country: /^[A-Z]{2}$/.test(country) ? country : "",
    page: Number.isFinite(page) ? Math.min(Math.max(page, 1), MAX_PAGE) : 1,
    ...(experience.length ? { experience } : {}),
    ...(mode.length ? { mode } : {}),
    ...(type.length ? { type } : {}),
    ...(salary.length ? { salary } : {}),
    ...(payMin ? { payMin } : {}),
    ...(payMax ? { payMax } : {}),
    ...(posted ? { posted } : {}),
    ...(by ? { by } : {}),
    ...(one(raw.sort) === "new" ? { sort: "new" as const } : {}),
  };
}

/** Same filters, back into an address, for the pager and the form. */
export function filtersToQuery(f: Partial<JobFilters>, page?: number): string {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.place) p.set("place", f.place);
  if (f.country) p.set("country", f.country);
  if (f.remote) p.set("remote", "1");
  if (f.experience?.length) p.set("experience", f.experience.join(","));
  if (f.mode?.length) p.set("mode", f.mode.join(","));
  if (f.type?.length) p.set("type", f.type.join(","));
  if (f.salary?.length) p.set("salary", f.salary.join(","));
  if (f.payMin) p.set("payMin", String(f.payMin));
  if (f.payMax) p.set("payMax", String(f.payMax));
  if (f.posted) p.set("posted", String(f.posted));
  if (f.by) p.set("by", f.by);
  if (f.sort) p.set("sort", f.sort);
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
  if (f.experience?.length) {
    params.push(f.experience);
    parts.push(`j.experience_level = ANY($${params.length}::text[])`);
  }
  if (f.type?.length) {
    params.push(f.type);
    parts.push(`j.job_type = ANY($${params.length}::text[])`);
  }
  if (f.mode?.length) {
    params.push(f.mode);
    // A job a feed marks remote is remote even when its text never said so.
    parts.push(`(j.work_mode = ANY($${params.length}::text[])${f.mode.includes("remote") ? " OR j.remote" : ""})`);
  }
  if (f.posted) {
    params.push(f.posted);
    parts.push(`j.first_seen_at >= $1::timestamptz - make_interval(days => $${params.length}::int)`);
  }
  if (f.salary?.length) {
    // Bands are rupees a year. A job sits in one only when its row would show that figure (rupees, at least ₹2 lakh a
    // year: smaller figures are monthly or hourly pay sent as if yearly and are never shown), and "not disclosed" is every
    // job whose row shows no pay, so the filter and the rows always agree.
    const SHOWN_INR = "j.currency = 'INR' AND COALESCE(j.salary_min, j.salary_max) >= 200000";
    const ors = f.salary.map((id) => {
      const b = SALARY_BANDS.find((x) => x.id === id);
      if (!b) return null;
      if (b.id === "none") {
        return "(j.currency IS NULL OR COALESCE(j.salary_min, j.salary_max) IS NULL OR COALESCE(j.salary_min, j.salary_max) < CASE WHEN j.currency = 'INR' THEN 200000 ELSE 20000 END)";
      }
      const lo = b.min * 100_000;
      const hi = b.max == null ? null : b.max * 100_000;
      return `(${SHOWN_INR} AND COALESCE(j.salary_max, j.salary_min) >= ${lo}${hi == null ? "" : ` AND COALESCE(j.salary_min, j.salary_max) < ${hi}`})`;
    }).filter(Boolean);
    if (ors.length) parts.push(`(${ors.join(" OR ")})`);
  }
  if (f.payMin || f.payMax) {
    // Dollars a year, and only a figure the row would show (at least $20,000: smaller ones are hourly or monthly pay sent as if yearly).
    parts.push("(j.currency = 'USD' AND COALESCE(j.salary_min, j.salary_max) >= 20000)");
    if (f.payMin) {
      params.push(f.payMin);
      parts.push(`COALESCE(j.salary_max, j.salary_min) >= $${params.length}`);
    }
    if (f.payMax) {
      params.push(f.payMax);
      parts.push(`COALESCE(j.salary_min, j.salary_max) <= $${params.length}`);
    }
  }
  if (f.by) {
    const own = Object.values(PROVIDERS).filter((p) => p.policy === "full" && p.id !== "usajobs").map((p) => `${p.id}:%`);
    params.push(own);
    parts.push(`${f.by === "company" ? "" : "NOT "}(j.source LIKE ANY($${params.length}::text[]))`);
  }
  if (f.excludeFor) {
    params.push(f.excludeFor);
    // A job the member hid, saved or tracks is not shown again in a feed meant to find new ones.
    parts.push(`NOT EXISTS (SELECT 1 FROM job_matches hm WHERE hm.user_id = $${params.length} AND hm.job_id = j.id AND hm.state IN ('dismissed', 'saved'))`);
    parts.push(`NOT EXISTS (SELECT 1 FROM job_applications ha WHERE ha.user_id = $${params.length} AND ha.job_id = j.id)`);
  }
  return { sql: parts.join(" AND "), params, qIndex };
}

/** The newest listed jobs for a filter, `limit` rows, without the total count: what the home feeds need. */
export async function listNewest(f: Omit<JobFilters, "page">, limit: number, now = new Date()): Promise<JobCard[]> {
  await ensureSchema();
  const w = where({ ...f, page: 1 }, now);
  const r = await pool.query(
    `SELECT ${CARD_COLS}
     FROM jobs j WHERE ${w.sql} ORDER BY j.first_seen_at DESC, j.id LIMIT ${Math.max(1, Math.floor(limit))}`,
    w.params
  );
  return r.rows.map(toCard);
}

/**
 * One page of a search, or with `rows` the first `rows` jobs (what "Show more jobs" asks for), plus the total.
 */
export async function searchJobs(f: JobFilters, now = new Date(), rows?: number): Promise<{ jobs: JobCard[]; total: number }> {
  await ensureSchema();
  const w = where(f, now);
  const limit = rows ? Math.min(Math.max(Math.floor(rows), 1), PAGE_SIZE * MAX_PAGE) : PAGE_SIZE;
  const offset = rows ? 0 : (f.page - 1) * PAGE_SIZE;
  const order = w.qIndex && f.sort !== "new"
    ? `ts_rank(j.search, websearch_to_tsquery('simple', $${w.qIndex})) DESC, j.first_seen_at DESC, j.id`
    : "j.first_seen_at DESC, j.id";
  const [list, count] = await Promise.all([
    pool.query(
      `SELECT ${CARD_COLS}
       FROM jobs j WHERE ${w.sql} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`,
      w.params
    ),
    pool.query(`SELECT count(*)::int AS n FROM jobs j WHERE ${w.sql}`, w.params),
  ]);
  return {
    total: count.rows[0].n,
    jobs: list.rows.map(toCard),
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
      `SELECT ${CARD_COLS}
       FROM jobs j WHERE ${sql} ORDER BY ${order} LIMIT ${Math.max(1, Math.floor(limit))}`,
      w.params
    ),
    pool.query(`SELECT count(*)::int AS n FROM jobs j WHERE ${sql}`, w.params),
  ]);
  return {
    total: count.rows[0].n,
    jobs: list.rows.map(toCard),
  };
}

/** How many listed jobs match a saved search and were first seen in (since, now]: the count of newJobsSince, without the job list. */
export async function countNewJobsSince(f: Omit<JobFilters, "page">, since: Date, now = new Date()): Promise<number> {
  await ensureSchema();
  const w = where({ ...f, page: 1 }, now);
  const sinceIdx = w.params.push(since);
  const untilIdx = w.params.push(now);
  const r = await pool.query(
    `SELECT count(*)::int AS n FROM jobs j WHERE ${w.sql} AND j.first_seen_at > $${sinceIdx} AND j.first_seen_at <= $${untilIdx}`,
    w.params
  );
  return r.rows[0].n;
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
  /** True when an admin marked this job with a scam warning. The page shows a banner. */
  scamWarning: boolean;
};

/** The job behind a slug in any state; the page decides what to show. Null when there is no such job. */
export async function getJobBySlug(slug: string, now = new Date()): Promise<JobDetail | null> {
  await ensureSchema();
  const r = await pool.query(
    `SELECT ${CARD_COLS}, j.status, j.expires_at, j.display, j.description_text, (j.scam_warning_at IS NOT NULL) AS scam_warning,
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
    ...toCard(x),
    status: x.status,
    expiresAt: x.expires_at,
    display: x.display,
    descriptionText: x.description_text,
    canonicalSlug: x.canonical_slug,
    scamWarning: Boolean(x.scam_warning),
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

/** The cities with the most listed jobs under a filter (the part of the place before the comma), for the City filter. */
export async function topCities(f: JobFilters, limit = 6, now = new Date()): Promise<{ city: string; n: number }[]> {
  await ensureSchema();
  // The city list ignores the city the visitor picked, so choosing one does not hide the others.
  const w = where({ ...f, place: "", page: 1 }, now);
  const r = await pool.query(
    `SELECT btrim(split_part(j.location_text, ',', 1)) AS city, count(*)::int AS n
       FROM jobs j WHERE ${w.sql} AND j.location_text IS NOT NULL AND btrim(split_part(j.location_text, ',', 1)) <> ''
        AND lower(btrim(split_part(j.location_text, ',', 1))) NOT IN ('remote', 'anywhere', 'hybrid', 'multiple locations')
      GROUP BY 1 ORDER BY n DESC, city LIMIT ${Math.max(1, Math.floor(limit))}`,
    w.params
  );
  return r.rows.map((x) => ({ city: x.city as string, n: x.n as number }));
}

/** How many listed jobs match, and nothing else: what the phone filter sheet asks for as someone changes the choices. */
export async function countJobs(f: JobFilters, now = new Date()): Promise<number> {
  await ensureSchema();
  const w = where(f, now);
  const r = await pool.query(`SELECT count(*)::int AS n FROM jobs j WHERE ${w.sql}`, w.params);
  return r.rows[0].n;
}
