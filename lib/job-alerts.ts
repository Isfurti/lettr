import { createHmac, randomUUID } from "node:crypto";
import pool, { ensureSchema } from "./db";
import { hashToken } from "./token-hash";
import {
  parseFilters,
  newJobsSince,
  countNewJobsSince,
  filtersToQuery,
  SALARY_BANDS,
  type JobFilters,
} from "./jobs-search";
import { PLAN_LIMITS, limitTier } from "./limits";
import { memberSlice } from "./matching";
import { ALERT_LOCAL_HOUR, isIndiaZone, localParts } from "./time-zone";
import { sendJobAlertEmail, getAppUrl } from "./email";
import { sourceCredit } from "./jobs/sources";
import {
  EXPERIENCE_LABEL,
  WORK_MODE_LABEL,
  type ExperienceLevel,
  type WorkMode,
} from "./jobs/classify";

/** Job alerts: a saved search that emails new jobs, daily or weekly (release 1 spec, section 3). */

/** The alerts run in this many scheduled calls, like the matching job, because one call has a time limit. */
export const ALERT_SLICES = 3;
/** Most jobs in one email. */
export const MAX_JOBS_PER_EMAIL = 10;

export type AlertQuery = Omit<JobFilters, "page">;
export type Frequency = "daily" | "weekly";

export type JobAlert = {
  id: string;
  userId: string;
  query: AlertQuery;
  frequency: Frequency;
  lastSentAt: Date | null;
  pausedAt: Date | null;
  createdAt: Date;
};

type Row = {
  id: string;
  user_id: string;
  query: unknown;
  frequency: string;
  last_sent_at: Date | null;
  paused_at: Date | null;
  created_at: Date;
};

/** Safe filters from anything a browser sends. Null when there is nothing to search for. */
export function alertQueryFrom(raw: unknown): AlertQuery | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const asText = (v: unknown) => (typeof v === "string" ? v : "");
  const list = (v: unknown) =>
    Array.isArray(v)
      ? v.filter((x) => typeof x === "string").join(",")
      : asText(v);
  const f = parseFilters({
    q: asText(r.q),
    place: asText(r.place),
    country: asText(r.country),
    remote: r.remote === true || r.remote === "1" ? "1" : "",
    experience: list(r.experience),
    mode: list(r.mode),
    salary: list(r.salary),
    by: asText(r.by),
  });
  const { page: _page, ...query } = f;
  void _page;
  return query.q ||
    query.place ||
    query.country ||
    query.remote ||
    query.experience?.length ||
    query.mode?.length ||
    query.salary?.length ||
    query.by
    ? query
    : null;
}

function fromRow(r: Row): JobAlert {
  return {
    id: r.id,
    userId: r.user_id,
    query: alertQueryFrom(r.query) ?? {
      q: "",
      place: "",
      country: "",
      remote: false,
    },
    frequency: r.frequency === "weekly" ? "weekly" : "daily",
    lastSentAt: r.last_sent_at,
    pausedAt: r.paused_at,
    createdAt: r.created_at,
  };
}

/** A short plain description of a search, e.g. "designer, in Delhi, India, remote". */
export function describeQuery(q: AlertQuery): string {
  const parts: string[] = [];
  if (q.q) parts.push(q.q);
  if (q.place) parts.push(`in ${q.place}`);
  if (q.country) parts.push(q.country);
  if (q.remote) parts.push("remote");
  if (q.experience?.length)
    parts.push(
      q.experience
        .map((e) => EXPERIENCE_LABEL[e as ExperienceLevel] ?? e)
        .join(" or ")
        .toLowerCase(),
    );
  if (q.mode?.length)
    parts.push(
      q.mode
        .map((m) => WORK_MODE_LABEL[m as WorkMode] ?? m)
        .join(" or ")
        .toLowerCase(),
    );
  if (q.salary?.length) {
    parts.push(
      q.salary
        .map((id) => {
          const b = SALARY_BANDS.find((x) => x.id === id);
          return !b
            ? id
            : b.id === "none"
              ? "pay not disclosed"
              : `${b.label} LPA`;
        })
        .join(" or "),
    );
  }
  if (q.by) parts.push(q.by === "company" ? "company sites" : "other sources");
  return parts.join(", ") || "all jobs";
}

/**
 * "3 new jobs since yesterday", "no new jobs this week": what each alert would have found in its own window (a day for
 * daily, a week for weekly). Paused alerts get "" (the page shows "Paused"). Counts only, a few at a time, so a long
 * list never takes the whole connection pool.
 */
export async function newJobsText(
  alerts: Pick<JobAlert, "query" | "frequency" | "pausedAt">[],
  now = new Date(),
): Promise<string[]> {
  const out: string[] = [];
  for (let i = 0; i < alerts.length; i += 4) {
    out.push(
      ...(await Promise.all(
        alerts.slice(i, i + 4).map(async (a) => {
          if (a.pausedAt) return "";
          const weekly = a.frequency === "weekly";
          const total = await countNewJobsSince(
            a.query,
            new Date(now.getTime() - (weekly ? 7 : 1) * DAY_MS),
            now,
          );
          const when = weekly ? "this week" : "since yesterday";
          return total === 0
            ? `no new jobs ${when}`
            : `${total.toLocaleString("en-US")} new ${total === 1 ? "job" : "jobs"} ${when}`;
        }),
      )),
    );
  }
  return out;
}

/**
 * The unsubscribe token of an alert. Only its hash is stored (unsubscribe_token_hash), as with the other single-use
 * links, so the table alone does not give anyone a working link. It is made from the alert id and the site secret, so
 * every email for the alert carries the same link, and an older email's link keeps working.
 */
export function unsubscribeToken(
  alertId: string,
  secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET,
): string {
  if (!secret)
    throw new Error(
      "No site secret is set, so alert unsubscribe links cannot be made",
    );
  return createHmac("sha256", secret)
    .update(`job-alert-unsubscribe:${alertId}`)
    .digest("hex");
}

export type CreateResult =
  | { status: "created"; alert: JobAlert }
  | { status: "invalid_query" }
  | { status: "unverified" }
  | { status: "limit"; limit: number }
  | { status: "no_user" };

/** Creates an alert for a member with a verified email, within the plan's limit (5 free, Premium unlimited). */
export async function createAlert(
  userId: string,
  rawQuery: unknown,
  frequency: unknown,
): Promise<CreateResult> {
  await ensureSchema();
  const query = alertQueryFrom(rawQuery);
  if (!query) return { status: "invalid_query" };
  const freq: Frequency = frequency === "weekly" ? "weekly" : "daily";
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // The member's row is locked, so two creates at once cannot both pass the limit.
    const u = await client.query(
      "SELECT email_verified, plan, created_at FROM users WHERE id = $1 FOR UPDATE",
      [userId],
    );
    const user = u.rows[0];
    if (!user) {
      await client.query("ROLLBACK");
      return { status: "no_user" };
    }
    if (!user.email_verified) {
      await client.query("ROLLBACK");
      return { status: "unverified" };
    }
    const limit = PLAN_LIMITS[limitTier(user)].jobAlerts;
    const n = await client.query(
      "SELECT count(*)::int AS n FROM job_alerts WHERE user_id = $1",
      [userId],
    );
    if (n.rows[0].n >= limit) {
      await client.query("ROLLBACK");
      return { status: "limit", limit };
    }
    const id = randomUUID();
    const ins = await client.query(
      "INSERT INTO job_alerts (id, user_id, query, frequency, unsubscribe_token_hash) VALUES ($1, $2, $3, $4, $5) RETURNING *",
      [
        id,
        userId,
        JSON.stringify(query),
        freq,
        hashToken(unsubscribeToken(id)),
      ],
    );
    await client.query("COMMIT");
    return { status: "created", alert: fromRow(ins.rows[0]) };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function listAlerts(userId: string): Promise<JobAlert[]> {
  await ensureSchema();
  const r = await pool.query(
    "SELECT * FROM job_alerts WHERE user_id = $1 ORDER BY created_at, id",
    [userId],
  );
  return r.rows.map(fromRow);
}

/** Pauses or resumes an alert, or changes how often it is sent. Only the owner's alert; null when there is none. */
export async function updateAlert(
  userId: string,
  id: string,
  change: { paused?: boolean; frequency?: unknown },
): Promise<JobAlert | null> {
  await ensureSchema();
  const sets: string[] = [];
  const params: unknown[] = [id, userId];
  if (typeof change.paused === "boolean")
    sets.push(
      change.paused
        ? "paused_at = COALESCE(paused_at, now())"
        : "paused_at = NULL",
    );
  if (change.frequency === "daily" || change.frequency === "weekly") {
    params.push(change.frequency);
    sets.push(`frequency = $${params.length}`);
  }
  if (!sets.length) {
    const r = await pool.query(
      "SELECT * FROM job_alerts WHERE id = $1 AND user_id = $2",
      [id, userId],
    );
    return r.rows[0] ? fromRow(r.rows[0]) : null;
  }
  const r = await pool.query(
    `UPDATE job_alerts SET ${sets.join(", ")} WHERE id = $1 AND user_id = $2 RETURNING *`,
    params,
  );
  return r.rows[0] ? fromRow(r.rows[0]) : null;
}

export async function deleteAlert(
  userId: string,
  id: string,
): Promise<boolean> {
  await ensureSchema();
  const r = await pool.query(
    "DELETE FROM job_alerts WHERE id = $1 AND user_id = $2",
    [id, userId],
  );
  return (r.rowCount ?? 0) > 0;
}

const TOKEN = /^[a-f0-9]{64}$/;

/** Whether this token belongs to a live alert (for the confirm page). */
export async function alertForToken(
  token: unknown,
): Promise<{ query: AlertQuery } | null> {
  if (typeof token !== "string" || !TOKEN.test(token)) return null;
  await ensureSchema();
  const r = await pool.query(
    "SELECT query FROM job_alerts WHERE unsubscribe_token_hash = $1",
    [hashToken(token)],
  );
  return r.rows[0]
    ? {
        query: alertQueryFrom(r.rows[0].query) ?? {
          q: "",
          place: "",
          country: "",
          remote: false,
        },
      }
    : null;
}

/** One-click unsubscribe: deletes that one alert. Safe to repeat. */
export async function unsubscribeByToken(
  token: unknown,
): Promise<"unsubscribed" | "unknown"> {
  if (typeof token !== "string" || !TOKEN.test(token)) return "unknown";
  await ensureSchema();
  const r = await pool.query(
    "DELETE FROM job_alerts WHERE unsubscribe_token_hash = $1",
    [hashToken(token)],
  );
  return (r.rowCount ?? 0) > 0 ? "unsubscribed" : "unknown";
}

const DAY_MS = 86_400_000;

/**
 * Whether an alert is due on this run. Daily alerts are checked every run. A weekly alert is checked on the
 * weekday it was created (in the member's time zone, India when none is saved) and not twice inside 6 days. A send that failed keeps its old last-sent time,
 * so a daily alert tries again the next day and a weekly one on its next day.
 */
export function alertIsDue(
  a: Pick<JobAlert, "frequency" | "lastSentAt" | "createdAt">,
  now: Date,
  timeZone?: string | null,
): boolean {
  if (a.frequency === "daily") return true;
  if (
    localParts(now, timeZone).weekday !==
    localParts(new Date(a.createdAt), timeZone).weekday
  )
    return false;
  return (
    !a.lastSentAt ||
    now.getTime() - new Date(a.lastSentAt).getTime() >= 6 * DAY_MS
  );
}

export type AlertSliceResult = {
  alerts: number;
  emailed: number;
  nothingNew: number;
  notDue: number;
  notSent: number;
  failed: number;
  skipped: number;
  elapsedMs: number;
};

type Sender = typeof sendJobAlertEmail;

/**
 * Sends the alerts of one slice of the members. Alerts sent longest ago (or never) go first. Never emails a paused
 * alert, an alert whose member has not verified the email, or an alert deleted by unsubscribing: the list is read once,
 * and each alert is checked again just before its email. A failed send leaves last_sent_at alone. After a send,
 * last_sent_at is the moment the new jobs were looked up, so a job first seen while the email was being made is
 * not skipped next time. With `dryRun` nothing is sent or changed; the counts say what would happen.
 */
export async function runAlertSlice(
  slice: number,
  opts: {
    budgetMs: number;
    now?: Date;
    clock?: () => number;
    onError?: (e: unknown) => void;
    dryRun?: boolean;
    send?: Sender;
    /** "india": members with no zone or an India zone, in `slice` of the three daily calls. "local": every other member, only while it is 10:30 where they are (the hourly call; `slice` is ignored). */
    who?: "india" | "local";
  },
): Promise<AlertSliceResult> {
  await ensureSchema();
  const clock = opts.clock ?? Date.now;
  const send = opts.send ?? sendJobAlertEmail;
  const start = clock();
  const out: AlertSliceResult = {
    alerts: 0,
    emailed: 0,
    nothingNew: 0,
    notDue: 0,
    notSent: 0,
    failed: 0,
    skipped: 0,
    elapsedMs: 0,
  };
  try {
    unsubscribeToken("check"); // no site secret: one error for the run, not one per alert
  } catch (e) {
    out.failed++;
    opts.onError?.(e);
    return out;
  }
  const r = await pool.query(
    `SELECT a.*, u.email, u.time_zone, u.alerts_on_since FROM job_alerts a JOIN users u ON u.id = a.user_id
      WHERE a.paused_at IS NULL AND u.alerts_off_at IS NULL AND u.email_verified = true AND u.email IS NOT NULL AND u.email <> ''
      ORDER BY a.last_sent_at ASC NULLS FIRST, a.id`,
  );
  const nowForSelect = opts.now ?? new Date();
  const local = opts.who === "local";
  const mine = (
    r.rows as (Row & { email: string; time_zone: string | null })[]
  ).filter((x) => {
    if (!local)
      return (
        isIndiaZone(x.time_zone) &&
        memberSlice(x.user_id, ALERT_SLICES) === slice
      );
    if (
      isIndiaZone(x.time_zone) ||
      localParts(nowForSelect, x.time_zone).hour !== ALERT_LOCAL_HOUR
    )
      return false;
    // One email a day: a doubled or late run never sends a second one inside the same morning.
    return (
      !x.last_sent_at ||
      nowForSelect.getTime() - new Date(x.last_sent_at).getTime() >=
        18 * 3_600_000
    );
  });
  for (const row of mine) {
    if (clock() - start >= opts.budgetMs) {
      out.skipped++;
      continue;
    }
    out.alerts++;
    const alert = fromRow(row);
    try {
      const now = opts.now ?? new Date();
      if (
        !alertIsDue(
          alert,
          now,
          (row as { time_zone?: string | null }).time_zone,
        )
      ) {
        out.notDue++;
        continue;
      }
      // Jobs that came in while the member had alerts switched off are not sent when they switch them back on: the window
      // starts at the later of the last email and the moment alerts were turned back on.
      const switchedOn = (row as { alerts_on_since?: Date | null }).alerts_on_since;
      const lastWindowStart = new Date(alert.lastSentAt ?? alert.createdAt);
      const since = switchedOn && switchedOn > lastWindowStart ? switchedOn : lastWindowStart;
      const found = await newJobsSince(
        alert.query,
        new Date(since),
        MAX_JOBS_PER_EMAIL,
        now,
      );
      if (found.total === 0) {
        out.nothingNew++;
        continue;
      }
      if (opts.dryRun) {
        out.emailed++;
        continue;
      }
      // Claim the alert: this moves last_sent_at to this run's time only if the alert is still active and nobody
      // else has sent it since the list was read. A second run at the same moment (a doubled cron event, a manual
      // run) gets nothing here and skips it; a pause, an unsubscribe or switching all alerts off during the run does too
      // (an email already being sent when they switch off can still arrive: that one is past the point of no return). A failed send puts
      // the old time back, below.
      const token = unsubscribeToken(alert.id);
      const claimed = await pool.query(
        `UPDATE job_alerts SET last_sent_at = $2::timestamptz, unsubscribe_token_hash = $4
          WHERE id = $1 AND paused_at IS NULL AND last_sent_at IS NOT DISTINCT FROM $3::timestamptz
            AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = job_alerts.user_id AND u.alerts_off_at IS NOT NULL)
          RETURNING id`,
        [alert.id, now, alert.lastSentAt, hashToken(token)], // the hash is re-saved so the emailed link works even if the site secret was changed
      );
      if (!claimed.rowCount) continue;
      const restore = () =>
        pool.query(
          "UPDATE job_alerts SET last_sent_at = $3::timestamptz WHERE id = $1 AND last_sent_at = $2::timestamptz",
          [alert.id, now, alert.lastSentAt],
        );
      const base = getAppUrl();
      let result: Awaited<ReturnType<Sender>>;
      try {
        result = await send({
          email: row.email,
          summary: describeQuery(alert.query),
          jobs: found.jobs.map((j) => ({
            title: j.title,
            company: j.companyName,
            place: j.locationText,
            source: sourceCredit(j.source).label,
            url: `${base}/jobs/${j.slug}`,
          })),
          total: found.total,
          searchUrl: `${base}/jobs${filtersToQuery(alert.query)}`,
          manageUrl: `${base}/jobs/alerts`,
          unsubscribeConfirmUrl: `${base}/jobs/alerts/unsubscribe?token=${token}`,
          unsubscribePostUrl: `${base}/api/jobs/alerts/unsubscribe?token=${token}`,
        });
      } catch (e) {
        await restore();
        throw e;
      }
      if (!result.sent) {
        await restore();
        // No email key (a preview) is expected, not an error. Either way last_sent_at stays, so nothing is lost.
        if (result.reason === "RESEND_API_KEY not configured") out.notSent++;
        else {
          out.failed++;
          opts.onError?.(
            new Error(
              `Job alert email not sent: ${result.reason ?? "unknown reason"}`,
            ),
          );
        }
        continue;
      }
      out.emailed++;
    } catch (e) {
      out.failed++;
      opts.onError?.(e);
    }
  }
  out.elapsedMs = clock() - start;
  return out;
}
