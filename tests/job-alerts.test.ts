import {
  describe,
  it,
  expect,
  afterAll,
  beforeAll,
  beforeEach,
  afterEach,
  vi,
} from "vitest";
import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
}));
vi.mock("@/components/PublicNav", () => ({ PublicNav: () => null }));
vi.mock("@/components/Footer", () => ({ Footer: () => null }));
let signedIn: string | null = null;
vi.mock("@/lib/auth", () => ({
  auth: async () =>
    signedIn ? { user: { id: signedIn, email: "x@example.com" } } : null,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));

import pool, { createUser } from "@/lib/db";
import { hashToken } from "@/lib/token-hash";
import {
  ALERT_SLICES,
  alertIsDue,
  alertQueryFrom,
  createAlert,
  deleteAlert,
  listAlerts,
  runAlertSlice,
  unsubscribeByToken,
  unsubscribeToken,
  updateAlert,
  type AlertSliceResult,
} from "@/lib/job-alerts";
import { memberSlice } from "@/lib/matching";
import { setJobAlertsOn } from "@/lib/member-settings";
import { sendEmail, sendJobAlertEmail } from "@/lib/email";

const NOW = new Date("2026-12-15T06:30:00Z"); // a Tuesday, 12:00 in India
const FAR = "2099-03-01";

const users: string[] = [];
const jobs: string[] = [];
/** Letters only, so full-text search treats it as one made-up word that no other test's jobs contain. */
let word = "";
const fresh = () =>
  "zq" +
  randomUUID()
    .replace(/-/g, "")
    .replace(/[0-9]/g, (d) => "ghijklmnop"[Number(d)]);

beforeAll(() => {
  vi.stubEnv("NEXTAUTH_SECRET", "test-secret-for-alerts");
  vi.stubEnv("AUTH_SECRET", "");
});
afterAll(async () => {
  vi.unstubAllEnvs();
  if (jobs.length)
    await pool.query("DELETE FROM jobs WHERE id = ANY($1)", [jobs]);
  if (users.length)
    await pool.query("DELETE FROM users WHERE id = ANY($1)", [users]);
  await pool.end();
});
beforeEach(() => {
  word = fresh();
  signedIn = null;
});

async function member(
  opts: { verified?: boolean; plan?: "free" | "pro" } = {},
) {
  const id = randomUUID();
  users.push(id);
  const email = `ja-${id}@example.com`;
  await createUser({
    id,
    email,
    passwordHash: "x",
    emailVerified: opts.verified !== false,
    countryCode: "IN",
    pricingTier: "value",
  });
  if (opts.plan === "pro")
    await pool.query(
      "UPDATE users SET plan = 'pro', pro_until = '2030-01-01' WHERE id = $1",
      [id],
    );
  return { id, email };
}

async function job(
  o: {
    title?: string;
    seen?: string;
    expires?: string;
    status?: string;
    slug?: string;
  } = {},
) {
  const id = randomUUID();
  jobs.push(id);
  const slug = o.slug ?? `job-${id.replace(/-/g, "").slice(0, 12)}`;
  await pool.query(
    `INSERT INTO jobs (id, source, source_job_id, company_name, title, apply_url, slug, location_text, country_code, remote, description_text, status, first_seen_at, last_seen_at, expires_at)
     VALUES ($1,'greenhouse:acme',$1,'Acme',$2,'https://example.com/a',$3,'Pune','IN',false,'x',$4,$5,$5,$6)`,
    [
      id,
      o.title ?? `${word} analyst`,
      slug,
      o.status ?? "active",
      o.seen ?? "2026-12-10T00:00:00Z",
      o.expires ?? FAR,
    ],
  );
  return { id, slug };
}

/** An alert made through the real code, dated so the tests do not depend on the day they run. */
async function alert(
  userId: string,
  over: {
    q?: string;
    frequency?: "daily" | "weekly";
    created?: string;
    lastSent?: string | null;
    paused?: boolean;
  } = {},
) {
  const res = await createAlert(
    userId,
    { q: over.q ?? word },
    over.frequency ?? "daily",
  );
  if (res.status !== "created")
    throw new Error(`alert not created: ${res.status}`);
  await pool.query(
    "UPDATE job_alerts SET created_at = $2, last_sent_at = $3, paused_at = $4 WHERE id = $1",
    [
      res.alert.id,
      over.created ?? "2026-12-01T00:00:00Z",
      over.lastSent ?? null,
      over.paused ? "2026-12-02T00:00:00Z" : null,
    ],
  );
  return res.alert;
}

type Sent = Parameters<typeof sendJobAlertEmail>[0];
function recorder(
  result: Awaited<ReturnType<typeof sendJobAlertEmail>> = { sent: true },
) {
  const sent: Sent[] = [];
  const send = async (p: Sent) => {
    sent.push(p);
    return result;
  };
  return { sent, send };
}

/** Every slice, since a member lands in one of them. */
async function runAll(
  opts: {
    now?: Date;
    send?: (p: Sent) => ReturnType<typeof sendJobAlertEmail>;
    dryRun?: boolean;
    onError?: (e: unknown) => void;
  } = {},
) {
  const total: AlertSliceResult[] = [];
  for (let s = 0; s < ALERT_SLICES; s++)
    total.push(
      await runAlertSlice(s, {
        budgetMs: 60_000,
        now: opts.now ?? NOW,
        send: opts.send,
        dryRun: opts.dryRun,
        onError: opts.onError,
      }),
    );
  return total;
}
const to = (sent: Sent[], email: string) =>
  sent.filter((s) => s.email === email);

describe("what an alert searches for", () => {
  it("keeps keywords, place, country and remote, and nothing else", () => {
    expect(
      alertQueryFrom({
        q: "  designer ",
        place: "Delhi",
        country: "in",
        remote: true,
        page: 9,
        evil: "x",
      }),
    ).toEqual({ q: "designer", place: "Delhi", country: "IN", remote: true });
  });
  it("refuses a search with nothing in it", () => {
    for (const bad of [
      null,
      undefined,
      "x",
      {},
      { q: "   " },
      { q: 5 },
      { country: "India" },
    ])
      expect(alertQueryFrom(bad)).toBeNull();
  });
});

describe("the unsubscribe link", () => {
  it("is the same every time, differs per alert, and only its hash is stored", async () => {
    const m = await member();
    const a = await alert(m.id);
    const b = await alert(m.id, { q: `${word} two` });
    expect(unsubscribeToken(a.id)).toBe(unsubscribeToken(a.id));
    expect(unsubscribeToken(a.id)).not.toBe(unsubscribeToken(b.id));
    const row = await pool.query(
      "SELECT unsubscribe_token_hash FROM job_alerts WHERE id = $1",
      [a.id],
    );
    expect(row.rows[0].unsubscribe_token_hash).toBe(
      hashToken(unsubscribeToken(a.id)),
    );
    expect(row.rows[0].unsubscribe_token_hash).not.toBe(unsubscribeToken(a.id));
  });
  it("cannot be made without a site secret", () => {
    expect(() => unsubscribeToken("x", "")).toThrow(/secret/);
  });
  it("needs a different secret to make the same token", () => {
    expect(unsubscribeToken("x", "one")).not.toBe(unsubscribeToken("x", "two"));
  });
});

describe("creating alerts", () => {
  it("needs a verified email", async () => {
    const m = await member({ verified: false });
    expect(await createAlert(m.id, { q: word }, "daily")).toEqual({
      status: "unverified",
    });
  });
  it("refuses an empty search", async () => {
    const m = await member();
    expect(await createAlert(m.id, {}, "daily")).toEqual({
      status: "invalid_query",
    });
  });
  it("lets a free member keep 5, even when several are created at once", async () => {
    const m = await member();
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        createAlert(m.id, { q: `${word} n${i}` }, "daily"),
      ),
    );
    expect(results.filter((r) => r.status === "created")).toHaveLength(5);
    expect(results.filter((r) => r.status === "limit")).toHaveLength(3);
    expect(await listAlerts(m.id)).toHaveLength(5);
  });
  it("has no limit for Premium", async () => {
    const m = await member({ plan: "pro" });
    for (let i = 0; i < 7; i++)
      expect(
        (await createAlert(m.id, { q: `${word} p${i}` }, "weekly")).status,
      ).toBe("created");
  });
  it("treats an unknown frequency as daily", async () => {
    const m = await member();
    const r = await createAlert(m.id, { q: word }, "hourly");
    expect(r.status === "created" && r.alert.frequency).toBe("daily");
  });
});

describe("changing and deleting alerts", () => {
  it("pauses, resumes and changes the frequency of your own alert only", async () => {
    const m = await member();
    const other = await member();
    const a = await alert(m.id);
    expect(
      (await updateAlert(m.id, a.id, { paused: true }))?.pausedAt,
    ).not.toBeNull();
    expect(
      (await updateAlert(m.id, a.id, { paused: false }))?.pausedAt,
    ).toBeNull();
    expect(
      (await updateAlert(m.id, a.id, { frequency: "weekly" }))?.frequency,
    ).toBe("weekly");
    expect(
      (await updateAlert(m.id, a.id, { frequency: "sometimes" }))?.frequency,
    ).toBe("weekly");
    expect(await updateAlert(other.id, a.id, { paused: true })).toBeNull();
    expect(await deleteAlert(other.id, a.id)).toBe(false);
    expect(await deleteAlert(m.id, a.id)).toBe(true);
    expect(await deleteAlert(m.id, a.id)).toBe(false);
  });
});

describe("unsubscribing", () => {
  it("deletes that one alert, and is safe to repeat", async () => {
    const m = await member();
    const a = await alert(m.id);
    const b = await alert(m.id, { q: `${word} other` });
    expect(await unsubscribeByToken(unsubscribeToken(a.id))).toBe(
      "unsubscribed",
    );
    expect(await unsubscribeByToken(unsubscribeToken(a.id))).toBe("unknown");
    expect((await listAlerts(m.id)).map((x) => x.id)).toEqual([b.id]);
  });
  it("ignores anything that is not a token", async () => {
    const m = await member();
    await alert(m.id);
    for (const bad of [
      null,
      undefined,
      "",
      "abc",
      "%",
      `${"a".repeat(63)}`,
      "A".repeat(64),
      "' OR 1=1 --",
    ])
      expect(await unsubscribeByToken(bad)).toBe("unknown");
    expect(await listAlerts(m.id)).toHaveLength(1);
  });
});

describe("when an alert is due", () => {
  const tuesday = "2026-12-01T00:00:00Z"; // same India weekday as NOW
  it("daily is always due", () => {
    expect(
      alertIsDue(
        { frequency: "daily", lastSentAt: NOW, createdAt: new Date(tuesday) },
        NOW,
      ),
    ).toBe(true);
  });
  it("weekly is due on its weekday, not on other days, and not twice in a week", () => {
    const weekly = {
      frequency: "weekly" as const,
      createdAt: new Date(tuesday),
    };
    expect(alertIsDue({ ...weekly, lastSentAt: null }, NOW)).toBe(true);
    expect(
      alertIsDue(
        { ...weekly, lastSentAt: new Date("2026-12-08T06:30:00Z") },
        NOW,
      ),
    ).toBe(true);
    expect(
      alertIsDue(
        { ...weekly, lastSentAt: new Date("2026-12-14T06:30:00Z") },
        NOW,
      ),
    ).toBe(false);
    expect(
      alertIsDue(
        { ...weekly, lastSentAt: null },
        new Date("2026-12-16T06:30:00Z"),
      ),
    ).toBe(false);
  });
  it("the weekday is the India weekday: 23:00 UTC on Monday is already Tuesday there", () => {
    const weekly = {
      frequency: "weekly" as const,
      createdAt: new Date(tuesday),
      lastSentAt: null,
    };
    expect(alertIsDue(weekly, new Date("2026-12-14T23:00:00Z"))).toBe(true);
  });
});

describe("sending the daily emails", () => {
  it("emails the new jobs once, with their source and page link, and not again", async () => {
    const m = await member();
    const a = await alert(m.id);
    const j1 = await job({ title: `${word} data analyst` });
    const j2 = await job({ title: `${word} designer` });
    const r1 = recorder();
    await runAll({ send: r1.send });
    const mail = to(r1.sent, m.email);
    expect(mail).toHaveLength(1);
    expect(mail[0].total).toBe(2);
    expect(mail[0].jobs.map((j) => j.url.split("/jobs/")[1]).sort()).toEqual(
      [j1.slug, j2.slug].sort(),
    );
    expect(mail[0].jobs[0].source).toBeTruthy();
    expect(mail[0].unsubscribeConfirmUrl).toContain(
      `/jobs/alerts/unsubscribe?token=${unsubscribeToken(a.id)}`,
    );
    expect(mail[0].unsubscribePostUrl).toContain(
      `/api/jobs/alerts/unsubscribe?token=${unsubscribeToken(a.id)}`,
    );
    // The run saved when the jobs were looked up.
    const row = await pool.query(
      "SELECT last_sent_at FROM job_alerts WHERE id = $1",
      [a.id],
    );
    expect(new Date(row.rows[0].last_sent_at).toISOString()).toBe(
      NOW.toISOString(),
    );
    // Second run: nothing new, so no email.
    const r2 = recorder();
    await runAll({ send: r2.send });
    expect(to(r2.sent, m.email)).toHaveLength(0);
  });

  describe("at 10:30 in the member's own time zone", () => {
    const winter10_30NY = new Date("2026-12-17T15:30:00Z"); // 10:30 in New York (UTC-5)
    const runLocal = (now: Date, r: ReturnType<typeof recorder>) =>
      runAlertSlice(0, { budgetMs: 60_000, now, send: r.send, who: "local" });
    const setZone = (id: string, zone: string | null) =>
      pool.query("UPDATE users SET time_zone = $2 WHERE id = $1", [id, zone]);

    it("emails a member in New York at 10:30 their time, and not an hour earlier or later", async () => {
      const m = await member();
      await setZone(m.id, "America/New_York");
      await alert(m.id);
      await job({
        title: `${word} data analyst`,
        seen: "2026-12-17T10:00:00Z",
      });
      const early = recorder();
      await runLocal(new Date("2026-12-17T14:30:00Z"), early);
      expect(to(early.sent, m.email)).toHaveLength(0);
      const late = recorder();
      await runLocal(new Date("2026-12-17T16:30:00Z"), late);
      expect(to(late.sent, m.email)).toHaveLength(0);
      const onTime = recorder();
      await runLocal(winter10_30NY, onTime);
      expect(to(onTime.sent, m.email)).toHaveLength(1);
    });

    it("keeps India members on the three daily calls, and the local call away from them", async () => {
      const india = await member();
      const noZone = await member();
      await setZone(india.id, "Asia/Kolkata");
      await alert(india.id);
      await alert(noZone.id);
      await job({
        title: `${word} data analyst`,
        seen: "2026-12-17T01:00:00Z",
      });
      // 10:30 India time is 05:00 UTC.
      const local = recorder();
      await runLocal(new Date("2026-12-17T05:00:00Z"), local);
      expect(to(local.sent, india.email)).toHaveLength(0);
      expect(to(local.sent, noZone.email)).toHaveLength(0);
      const daily = recorder();
      await runAll({ send: daily.send, now: new Date("2026-12-17T06:30:00Z") });
      expect(to(daily.sent, india.email)).toHaveLength(1);
      expect(to(daily.sent, noZone.email)).toHaveLength(1);
    });

    it("does not email a member in New York from the three India calls", async () => {
      const m = await member();
      await setZone(m.id, "America/New_York");
      await alert(m.id);
      await job({
        title: `${word} data analyst`,
        seen: "2026-12-14T10:00:00Z",
      });
      const r = recorder();
      await runAll({ send: r.send });
      expect(to(r.sent, m.email)).toHaveLength(0);
    });

    it("sends once a morning even if the call runs twice", async () => {
      const m = await member();
      await setZone(m.id, "America/Los_Angeles"); // 10:30 in Los Angeles is 18:30 UTC
      await alert(m.id);
      await job({
        title: `${word} data analyst`,
        seen: "2026-12-17T10:00:00Z",
      });
      const at = new Date("2026-12-17T18:30:00Z");
      const first = recorder();
      await runLocal(at, first);
      expect(to(first.sent, m.email)).toHaveLength(1);
      await job({ title: `${word} designer`, seen: "2026-12-17T18:35:00Z" });
      const again = recorder();
      await runLocal(new Date("2026-12-17T18:50:00Z"), again);
      expect(to(again.sent, m.email)).toHaveLength(0);
    });

    it("sends a weekly alert on the weekday it was created in the member's zone", async () => {
      const m = await member();
      await setZone(m.id, "America/New_York");
      // Created Wednesday 22:00 in New York = Thursday 03:00 UTC: Wednesday for them, Thursday for India.
      await alert(m.id, {
        frequency: "weekly",
        created: "2026-12-10T03:00:00Z",
      });
      await job({
        title: `${word} data analyst`,
        seen: "2026-12-16T10:00:00Z",
      });
      const wed = recorder();
      await runLocal(winter10_30NY, wed); // Thursday 17 Dec: not their day
      expect(to(wed.sent, m.email)).toHaveLength(0);
      const thu = recorder();
      await runLocal(new Date("2026-12-16T15:30:00Z"), thu); // Wednesday 16 Dec 10:30 in New York
      expect(to(thu.sent, m.email)).toHaveLength(1);
    });
  });

  it("sends only jobs first seen after the last email", async () => {
    const m = await member();
    await alert(m.id, { lastSent: "2026-12-12T00:00:00Z" });
    await job({ title: `${word} old`, seen: "2026-12-10T00:00:00Z" });
    const fresh1 = await job({
      title: `${word} new`,
      seen: "2026-12-13T00:00:00Z",
    });
    const r = recorder();
    await runAll({ send: r.send });
    const mail = to(r.sent, m.email);
    expect(mail).toHaveLength(1);
    expect(mail[0].jobs.map((j) => j.url)).toEqual([
      expect.stringContaining(fresh1.slug),
    ]);
  });

  it("does not use jobs that were already there when the alert was made", async () => {
    const m = await member();
    await alert(m.id, { created: "2026-12-12T00:00:00Z" });
    await job({ title: `${word} before`, seen: "2026-12-10T00:00:00Z" });
    const r = recorder();
    await runAll({ send: r.send });
    expect(to(r.sent, m.email)).toHaveLength(0);
  });

  it("sends no email when there is nothing new, and says so in the counts", async () => {
    const m = await member();
    await alert(m.id);
    const r = recorder();
    const out = await runAll({ send: r.send });
    expect(to(r.sent, m.email)).toHaveLength(0);
    expect(out.reduce((n, o) => n + o.nothingNew, 0)).toBeGreaterThanOrEqual(1);
  });

  it("shows at most ten jobs and the total", async () => {
    const m = await member();
    await alert(m.id);
    for (let i = 0; i < 13; i++) await job({ title: `${word} role ${i}` });
    const r = recorder();
    await runAll({ send: r.send });
    const mail = to(r.sent, m.email)[0];
    expect(mail.jobs).toHaveLength(10);
    expect(mail.total).toBe(13);
  });

  it("never mentions a job the site would not list: expired or hidden", async () => {
    const m = await member();
    await alert(m.id);
    await job({ title: `${word} expired`, expires: "2026-12-01T00:00:00Z" });
    await job({ title: `${word} hidden`, status: "hidden" });
    const ok = await job({ title: `${word} fine` });
    const r = recorder();
    await runAll({ send: r.send });
    expect(to(r.sent, m.email)[0].jobs.map((j) => j.url)).toEqual([
      expect.stringContaining(ok.slug),
    ]);
  });

  it("never emails a paused alert, an unsubscribed one, or a member who has not verified the email", async () => {
    const paused = await member();
    await alert(paused.id, { paused: true });
    const gone = await member();
    const g = await alert(gone.id);
    await unsubscribeByToken(unsubscribeToken(g.id));
    const unverified = await member();
    await alert(unverified.id);
    await pool.query("UPDATE users SET email_verified = false WHERE id = $1", [
      unverified.id,
    ]);
    await job();
    const r = recorder();
    await runAll({ send: r.send });
    for (const m of [paused, gone, unverified])
      expect(to(r.sent, m.email)).toHaveLength(0);
  });

  it("does not email an alert that was paused or deleted after the run started", async () => {
    const m = await member();
    const first = await alert(m.id, { q: word });
    const second = await alert(m.id, { q: `${word} second` });
    const third = await alert(m.id, { q: `${word} third` });
    await job({ title: `${word} second third` });
    await job({ title: `${word}` });
    const r = recorder();
    // Whichever alert goes first: while its email is being sent, the member pauses one other alert and deletes the last.
    const send = async (p: Sent) => {
      const mine = [first, second, third].filter(
        (a) => !p.unsubscribePostUrl.includes(unsubscribeToken(a.id)),
      );
      await pool.query(
        "UPDATE job_alerts SET paused_at = now() WHERE id = $1",
        [mine[0].id],
      );
      await pool.query("DELETE FROM job_alerts WHERE id = $1", [mine[1].id]);
      return r.send(p);
    };
    await runAll({ send });
    expect(to(r.sent, m.email)).toHaveLength(1);
  });

  it("a failed send keeps the old last-sent time, so the next run tries again with the same jobs", async () => {
    const m = await member();
    const a = await alert(m.id, { lastSent: "2026-12-12T00:00:00Z" });
    const j = await job({ title: `${word} new`, seen: "2026-12-13T00:00:00Z" });
    const errors: unknown[] = [];
    const bad = recorder({
      sent: false,
      reason: "Resend returned 500",
      retryable: true,
    });
    const out = await runAll({
      send: bad.send,
      onError: (e) => errors.push(e),
    });
    expect(out.reduce((n, o) => n + o.failed, 0)).toBeGreaterThanOrEqual(1);
    expect(errors.length).toBeGreaterThanOrEqual(1);
    const row = await pool.query(
      "SELECT last_sent_at FROM job_alerts WHERE id = $1",
      [a.id],
    );
    expect(new Date(row.rows[0].last_sent_at).toISOString()).toBe(
      "2026-12-12T00:00:00.000Z",
    );
    const good = recorder();
    await runAll({ send: good.send });
    expect(to(good.sent, m.email)[0].jobs.map((x) => x.url)).toEqual([
      expect.stringContaining(j.slug),
    ]);
  });

  it("with no email key (a preview) nothing is lost and nothing is reported as an error", async () => {
    const m = await member();
    const a = await alert(m.id);
    await job();
    const errors: unknown[] = [];
    const noKey = recorder({
      sent: false,
      reason: "RESEND_API_KEY not configured",
      retryable: false,
    });
    const out = await runAll({
      send: noKey.send,
      onError: (e) => errors.push(e),
    });
    expect(out.reduce((n, o) => n + o.notSent, 0)).toBeGreaterThanOrEqual(1);
    expect(errors).toHaveLength(0);
    const row = await pool.query(
      "SELECT last_sent_at FROM job_alerts WHERE id = $1",
      [a.id],
    );
    expect(row.rows[0].last_sent_at).toBeNull();
  });

  it("a weekly alert goes out on its day only", async () => {
    const m = await member();
    await alert(m.id, { frequency: "weekly", created: "2026-12-01T00:00:00Z" }); // a Tuesday
    await job();
    const wed = recorder();
    await runAll({ send: wed.send, now: new Date("2026-12-16T06:30:00Z") });
    expect(to(wed.sent, m.email)).toHaveLength(0);
    const tue = recorder();
    await runAll({ send: tue.send, now: NOW });
    expect(to(tue.sent, m.email)).toHaveLength(1);
  });

  it("a dry run sends nothing and changes nothing", async () => {
    const m = await member();
    const a = await alert(m.id);
    await job();
    const r = recorder();
    const out = await runAll({ send: r.send, dryRun: true });
    expect(r.sent).toHaveLength(0);
    expect(out.reduce((n, o) => n + o.emailed, 0)).toBeGreaterThanOrEqual(1);
    const row = await pool.query(
      "SELECT last_sent_at FROM job_alerts WHERE id = $1",
      [a.id],
    );
    expect(row.rows[0].last_sent_at).toBeNull();
  });

  it("each member is handled by exactly one slice", async () => {
    const m = await member();
    await alert(m.id);
    await job();
    const r = recorder();
    await runAll({ send: r.send });
    expect(to(r.sent, m.email)).toHaveLength(1);
  });

  it("stops starting new alerts when the time budget is used up", async () => {
    const m = await member();
    await alert(m.id);
    await job();
    let t = 0;
    const out = await runAlertSlice(memberSlice(m.id, ALERT_SLICES), {
      budgetMs: 10,
      now: NOW,
      clock: () => (t += 100),
      send: recorder().send,
    });
    expect(out.skipped).toBeGreaterThanOrEqual(1);
  });
});

describe("safety around the send", () => {
  it("two runs at the same moment send one email, not two", async () => {
    const m = await member();
    await alert(m.id);
    await job();
    const r = recorder();
    const slice = memberSlice(m.id, ALERT_SLICES);
    await Promise.all(
      [0, 1, 2].map(() =>
        runAlertSlice(slice, { budgetMs: 60_000, now: NOW, send: r.send }),
      ),
    );
    expect(to(r.sent, m.email)).toHaveLength(1);
  });

  it("a send that throws puts the old time back", async () => {
    const m = await member();
    const a = await alert(m.id, { lastSent: "2026-12-12T00:00:00Z" });
    await job({ seen: "2026-12-13T00:00:00Z" });
    const errors: unknown[] = [];
    await runAll({
      send: async () => {
        throw new Error("boom");
      },
      onError: (e) => errors.push(e),
    });
    expect(errors.length).toBeGreaterThanOrEqual(1);
    const row = await pool.query(
      "SELECT last_sent_at FROM job_alerts WHERE id = $1",
      [a.id],
    );
    expect(new Date(row.rows[0].last_sent_at).toISOString()).toBe(
      "2026-12-12T00:00:00.000Z",
    );
  });

  it("the link in the email still works after the site secret changes", async () => {
    const m = await member();
    const a = await alert(m.id);
    await job();
    vi.stubEnv("NEXTAUTH_SECRET", "a-new-secret-after-rotation");
    const r = recorder();
    await runAll({ send: r.send });
    const link = new URL(to(r.sent, m.email)[0].unsubscribePostUrl);
    expect(await unsubscribeByToken(link.searchParams.get("token"))).toBe(
      "unsubscribed",
    );
    expect(await listAlerts(m.id)).toHaveLength(0);
    expect(unsubscribeToken(a.id)).toBe(link.searchParams.get("token"));
    vi.stubEnv("NEXTAUTH_SECRET", "test-secret-for-alerts");
  });

  it("with no site secret the run reports one error and sends nothing", async () => {
    const m = await member();
    await alert(m.id);
    await job();
    vi.stubEnv("NEXTAUTH_SECRET", "");
    const errors: unknown[] = [];
    const r = recorder();
    const out = await runAlertSlice(0, {
      budgetMs: 60_000,
      now: NOW,
      send: r.send,
      onError: (e) => errors.push(e),
    });
    vi.stubEnv("NEXTAUTH_SECRET", "test-secret-for-alerts");
    expect(errors).toHaveLength(1);
    expect(out.failed).toBe(1);
    expect(r.sent).toHaveLength(0);
  });

  it("a job first seen after the run's clock is left for the next email", async () => {
    const m = await member();
    await alert(m.id);
    await job({ title: `${word} later`, seen: "2026-12-16T00:00:00Z" });
    const r = recorder();
    await runAll({ send: r.send });
    expect(to(r.sent, m.email)).toHaveLength(0);
    const next = recorder();
    await runAll({ send: next.send, now: new Date("2026-12-17T06:30:00Z") });
    expect(to(next.sent, m.email)).toHaveLength(1);
  });
});

describe("the alert email", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.stubEnv("NEXTAUTH_SECRET", "test-secret-for-alerts");
  });
  const params = (over: Partial<Sent> = {}): Sent => ({
    email: "a@example.com",
    summary: "designer, in Pune",
    jobs: [
      {
        title: "Designer",
        company: "Acme",
        place: "Pune",
        source: "Greenhouse",
        url: "https://x.test/jobs/designer-acme",
      },
    ],
    total: 3,
    searchUrl: "https://x.test/jobs?q=designer",
    manageUrl: "https://x.test/jobs/alerts",
    unsubscribeConfirmUrl: "https://x.test/jobs/alerts/unsubscribe?token=t",
    unsubscribePostUrl: "https://x.test/api/jobs/alerts/unsubscribe?token=t",
    ...over,
  });
  function capture() {
    const bodies: Record<string, unknown>[] = [];
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init: { body: string }) => {
        bodies.push(JSON.parse(init.body));
        return new Response("{}", { status: 200 });
      }),
    );
    return bodies;
  }

  it("carries the unsubscribe link, the one-click headers, the source and the job link", async () => {
    const bodies = capture();
    expect((await sendJobAlertEmail(params())).sent).toBe(true);
    const b = bodies[0] as {
      text: string;
      subject: string;
      headers: Record<string, string>;
    };
    expect(b.headers["List-Unsubscribe"]).toBe(
      "<https://x.test/api/jobs/alerts/unsubscribe?token=t>",
    );
    expect(b.headers["List-Unsubscribe-Post"]).toBe(
      "List-Unsubscribe=One-Click",
    );
    expect(b.text).toContain("Source: Greenhouse");
    expect(b.text).toContain("https://x.test/jobs/designer-acme");
    expect(b.text).toContain("https://x.test/jobs/alerts/unsubscribe?token=t");
    expect(b.text).toContain("2 more new jobs: https://x.test/jobs?q=designer");
    expect(b.subject).toBe("3 new jobs: designer, in Pune");
  });

  it("puts a job title with line breaks on one line, so it cannot add lines to the email", async () => {
    const bodies = capture();
    await sendJobAlertEmail(
      params({
        jobs: [
          {
            title: "Designer\nhttps://evil.test\r\nPay now",
            company: "Acme",
            place: null,
            source: "Greenhouse",
            url: "https://x.test/jobs/a",
          },
        ],
        total: 1,
      }),
    );
    expect((bodies[0] as { text: string }).text).not.toMatch(/Designer\n/);
  });

  it("sendEmail passes headers through, and refuses one that could inject another", async () => {
    const bodies = capture();
    await sendEmail({
      to: "a@example.com",
      subject: "s",
      text: "t",
      headers: { "X-One": "1" },
    });
    expect((bodies[0] as { headers: unknown }).headers).toEqual({
      "X-One": "1",
    });
    for (const bad of [
      { "X\nBad": "1" } as Record<string, string>,
      { "X-One": "1\r\nBcc: z@example.com" },
      { "X-One": " " },
      { "": "1" },
    ]) {
      const r = await sendEmail({
        to: "a@example.com",
        subject: "s",
        text: "t",
        headers: bad,
      });
      expect(r).toMatchObject({ sent: false, retryable: false });
    }
    expect(bodies).toHaveLength(1);
  });

  it("sends no headers field when none are given", async () => {
    const bodies = capture();
    await sendEmail({ to: "a@example.com", subject: "s", text: "t" });
    expect("headers" in bodies[0]).toBe(false);
  });
});

describe("the alerts API", () => {
  const call = async (
    method: "GET" | "POST" | "PATCH" | "DELETE",
    body?: unknown,
  ) => {
    const mod = await import("@/app/api/jobs/alerts/route");
    const req = new Request("https://x.test/api/jobs/alerts", {
      method,
      headers: { "Content-Type": "application/json" },
      body:
        method === "GET" || body === undefined
          ? undefined
          : JSON.stringify(body),
    });
    const res = await (mod[method] as (r: Request) => Promise<Response>)(req);
    return { status: res.status, body: await res.json() };
  };

  it("answers 401 to everyone signed out", async () => {
    for (const m of ["GET", "POST", "PATCH", "DELETE"] as const)
      expect((await call(m, {})).status).toBe(401);
  });

  it("keeps the experience, work mode, pay band and source of the search it was saved from", async () => {
    const m = await member();
    signedIn = m.id;
    const made = await call("POST", {
      q: word,
      country: "IN",
      experience: ["fresher", "1-3"],
      mode: ["hybrid"],
      salary: ["6-10"],
      by: "company",
      frequency: "daily",
    });
    expect(made.status).toBe(201);
    const summary = made.body.alert.summary as string;
    for (const part of ["fresher", "1 to 3", "hybrid", "company sites"])
      expect(summary.toLowerCase()).toContain(part.split(" ")[0]);
    const { listAlerts } = await import("@/lib/job-alerts");
    const [stored] = await listAlerts(m.id);
    expect(stored.query).toMatchObject({
      country: "IN",
      experience: ["fresher", "1-3"],
      mode: ["hybrid"],
      salary: ["6-10"],
      by: "company",
    });
  });

  it("creates, lists, pauses and deletes, and never shows the unsubscribe token", async () => {
    const m = await member();
    signedIn = m.id;
    const made = await call("POST", {
      q: word,
      place: "Pune",
      frequency: "weekly",
    });
    expect(made.status).toBe(201);
    const id = made.body.alert.id as string;
    expect(JSON.stringify(made.body)).not.toContain(unsubscribeToken(id));
    const list = await call("GET");
    expect(list.body.alerts).toHaveLength(1);
    expect(list.body.limit).toBe(5);
    expect(list.body.emailVerified).toBe(true);
    expect(JSON.stringify(list.body)).not.toContain(unsubscribeToken(id));
    expect((await call("PATCH", { id, paused: true })).body.alert.paused).toBe(
      true,
    );
    expect((await call("DELETE", { id })).status).toBe(200);
    expect((await call("DELETE", { id })).status).toBe(404);
  });

  it("explains each refusal", async () => {
    const m = await member({ verified: false });
    signedIn = m.id;
    expect(await call("POST", { q: word })).toMatchObject({
      status: 403,
      body: { verifyRequired: true },
    });
    const v = await member();
    signedIn = v.id;
    expect((await call("POST", {})).status).toBe(400);
    for (let i = 0; i < 5; i++) await call("POST", { q: `${word} ${i}` });
    expect(await call("POST", { q: `${word} extra` })).toMatchObject({
      status: 403,
      body: { upgradeRequired: true },
    });
  });

  it("cannot touch another member's alert", async () => {
    const a = await member();
    const b = await member();
    signedIn = a.id;
    const id = (await call("POST", { q: word })).body.alert.id as string;
    signedIn = b.id;
    expect((await call("PATCH", { id, paused: true })).status).toBe(404);
    expect((await call("DELETE", { id })).status).toBe(404);
    expect((await call("GET")).body.alerts).toHaveLength(0);
    expect((await call("PATCH", {})).status).toBe(400);
  });
});

describe("the unsubscribe route and page", () => {
  const post = async (token: string | null) => {
    const mod = await import("@/app/api/jobs/alerts/unsubscribe/route");
    const res = await mod.POST(
      new Request(
        `https://x.test/api/jobs/alerts/unsubscribe${token === null ? "" : `?token=${encodeURIComponent(token)}`}`,
        {
          method: "POST",
          body: "List-Unsubscribe=One-Click",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
        },
      ),
    );
    return { status: res.status, body: await res.json() };
  };

  it("needs no sign-in: the one-click POST removes the alert, and repeating it is fine", async () => {
    const m = await member();
    const a = await alert(m.id);
    expect(await post(unsubscribeToken(a.id))).toEqual({
      status: 200,
      body: { ok: true, status: "unsubscribed" },
    });
    expect(await post(unsubscribeToken(a.id))).toEqual({
      status: 200,
      body: { ok: true, status: "unknown" },
    });
    expect(await listAlerts(m.id)).toHaveLength(0);
  });

  it("answers 400 to a malformed token and changes nothing", async () => {
    const m = await member();
    await alert(m.id);
    for (const bad of [null, "", "nope"])
      expect((await post(bad)).status).toBe(400);
    expect(await listAlerts(m.id)).toHaveLength(1);
  });

  it("has no GET: opening the link in an email only shows the confirm page", async () => {
    const mod = await import("@/app/api/jobs/alerts/unsubscribe/route");
    expect((mod as Record<string, unknown>).GET).toBeUndefined();
  });

  it("the confirm page shows the alert and does not delete it", async () => {
    const m = await member();
    const a = await alert(m.id, { q: `${word} nurse` });
    const Page = (await import("@/app/jobs/alerts/unsubscribe/page")).default;
    const html = renderToStaticMarkup(
      await Page({
        searchParams: Promise.resolve({ token: unsubscribeToken(a.id) }),
      }),
    );
    expect(html).toContain(`${word} nurse`);
    expect(html).toContain("Unsubscribe");
    expect(await listAlerts(m.id)).toHaveLength(1);
  });

  it("the confirm page for a gone alert or a bad token says so, without an unsubscribe button", async () => {
    const Page = (await import("@/app/jobs/alerts/unsubscribe/page")).default;
    for (const token of ["nope", "a".repeat(64), undefined]) {
      const html = renderToStaticMarkup(
        await Page({ searchParams: Promise.resolve({ token }) }),
      );
      expect(html).toContain("already gone");
      expect(html).not.toContain("<button");
    }
  });
});

describe("the alerts cron route", () => {
  const get = async (slice: string, secret?: string, query = "") => {
    const mod = await import("@/app/api/cron/jobs-alerts/[slice]/route");
    return mod.GET(
      new Request(`https://x.test/api/cron/jobs-alerts/${slice}${query}`, {
        headers: secret ? { authorization: `Bearer ${secret}` } : {},
      }),
      {
        params: Promise.resolve({ slice }),
      },
    );
  };
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", "cron-secret");
  });

  it("answers 401 without the secret", async () => {
    expect((await get("0")).status).toBe(401);
    expect((await get("0", "wrong")).status).toBe(401);
  });
  it("answers 401 when no secret is set at all", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await get("0", "")).status).toBe(401);
  });
  it("refuses a slice that does not exist", async () => {
    for (const s of ["3", "-1", "x", "1.5"])
      expect((await get(s, "cron-secret")).status).toBe(400);
  });
  it("a dry run answers with counts only", async () => {
    const res = await get("0", "cron-secret", "?dryRun=1");
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ ok: true, dryRun: true });
    expect(JSON.stringify(body)).not.toContain("@");
  });
});

describe("time zones", () => {
  it("reads the hour and weekday of a moment in a zone, and falls back to India for a bad one", async () => {
    const { localParts, validTimeZone, isIndiaZone } =
      await import("@/lib/time-zone");
    expect(
      localParts(new Date("2026-12-17T15:30:00Z"), "America/New_York"),
    ).toEqual({ hour: 10, weekday: 4 });
    expect(localParts(new Date("2026-12-17T05:00:00Z"), null)).toEqual({
      hour: 10,
      weekday: 4,
    });
    expect(localParts(new Date("2026-12-17T05:00:00Z"), "not/a-zone")).toEqual({
      hour: 10,
      weekday: 4,
    });
    expect(validTimeZone("Europe/London")).toBe("Europe/London");
    for (const bad of ["", "x/y", 5, null, "a".repeat(80)])
      expect(validTimeZone(bad)).toBeNull();
    expect(
      isIndiaZone(null) &&
        isIndiaZone("Asia/Calcutta") &&
        !isIndiaZone("America/Chicago"),
    ).toBe(true);
  });

  it("saves the member's own zone through the API, and refuses a bad one or a signed-out caller", async () => {
    const m = await member();
    const { POST } = await import("@/app/api/jobs/alerts/time-zone/route");
    const post = (body: unknown) =>
      POST(
        new Request("https://x.test/api/jobs/alerts/time-zone", {
          method: "POST",
          body: JSON.stringify(body),
        }),
      );
    signedIn = null;
    expect((await post({ timeZone: "America/Chicago" })).status).toBe(401);
    signedIn = m.id;
    expect((await post({ timeZone: "nope" })).status).toBe(400);
    expect((await post({ timeZone: "America/Chicago" })).status).toBe(200);
    const row = await pool.query("SELECT time_zone FROM users WHERE id = $1", [
      m.id,
    ]);
    expect(row.rows[0].time_zone).toBe("America/Chicago");
  });
});

describe("the alerts page", () => {
  const render = async (sp: Record<string, string> = {}) => {
    const { default: Page } = await import("@/app/jobs/alerts/page");
    return renderToStaticMarkup(
      await Page({ searchParams: Promise.resolve(sp) }),
    );
  };

  it("lists the alerts first, with how often, whether they are paused and what each would find", async () => {
    const m = await member();
    signedIn = m.id;
    const daily = await alert(m.id, { q: word, frequency: "daily" });
    await alert(m.id, {
      q: `${word} other`,
      frequency: "weekly",
      paused: true,
    });
    await job({ title: `${word} analyst`, seen: new Date().toISOString() });
    const html = await render();
    expect(html.indexOf("Your alerts")).toBeGreaterThan(-1);
    expect(html.indexOf("Your alerts")).toBeLessThan(html.indexOf("New alert"));
    expect(html).toContain(">Daily<");
    expect(html).toContain(">Weekly<");
    expect(html).toContain("Paused");
    expect(html).toContain("1 new job since yesterday");
    expect(html).toContain(`Delete alert: ${word}`);
    // The left card counts alerts instead of the tracker.
    expect(html).toMatch(/Alerts on<\/dt><dd[^>]*>1</);
    expect(html).toMatch(/Saved searches<\/dt><dd[^>]*>2</);
    expect(html).not.toContain(">Suggested<");
    expect(daily.id).toBeTruthy();
  });

  it("has the design's form: title or skill, city, experience, how often, Save alert, and the email note", async () => {
    const m = await member();
    signedIn = m.id;
    const html = await render();
    for (const t of [
      "New alert",
      "Job title or skill",
      "City",
      "Experience",
      "How often",
      "Save alert",
      "Alerts are sent to your verified email.",
    ])
      expect(html).toContain(t);
    expect(html).toContain("Any experience");
    expect(html).toContain("Fresher");
    expect(html).toContain("You have no alerts yet.");
  });

  it("starts from the search it was opened from, and says what the form has no field for", async () => {
    const m = await member();
    signedIn = m.id;
    const html = await render({
      q: "data analyst",
      place: "Pune",
      experience: "fresher",
      mode: "hybrid",
      country: "IN",
      salary: "6-10",
      by: "company",
    });
    expect(html).toContain('value="data analyst"');
    expect(html).toContain('value="Pune"');
    expect(html).toMatch(/<option value="fresher" selected/);
    expect(html).toContain("Also saved from your search:");
    expect(html).toContain("hybrid");
    expect(html).toContain("a pay band");
    expect(html).toContain("company sites only");
    expect(html).toContain("Don&#x27;t include these");
  });

  it("counts new jobs in each alert's own window", async () => {
    const { newJobsText } = await import("@/lib/job-alerts");
    await job({ title: `${word} analyst`, seen: "2026-12-14T20:00:00Z" });
    const q = { q: word, place: "", remote: false, country: "" };
    expect(
      await newJobsText(
        [{ query: q, frequency: "daily", pausedAt: null }],
        NOW,
      ),
    ).toEqual(["1 new job since yesterday"]);
    expect(
      await newJobsText(
        [{ query: q, frequency: "daily", pausedAt: new Date() }],
        NOW,
      ),
    ).toEqual([""]);
    expect(
      await newJobsText(
        [{ query: q, frequency: "weekly", pausedAt: null }],
        NOW,
      ),
    ).toEqual(["1 new job this week"]);
    expect(
      await newJobsText(
        [
          {
            query: { ...q, q: `${word}zzz` },
            frequency: "weekly",
            pausedAt: null,
          },
        ],
        NOW,
      ),
    ).toEqual(["no new jobs this week"]);
  });
});

describe("Job alerts switched off in Settings", () => {
  it("sends nothing while off, in the slices and in the local-time run, and keeps the alerts", async () => {
    const m = await member();
    await alert(m.id);
    await job();
    await setJobAlertsOn(m.id, false);
    const r = recorder();
    await runAll({ send: r.send });
    expect(to(r.sent, m.email)).toHaveLength(0);
    expect((await listAlerts(m.id)).length).toBe(1);
    const ny = await member();
    await pool.query(
      "UPDATE users SET time_zone = 'America/New_York' WHERE id = $1",
      [ny.id],
    );
    await alert(ny.id);
    await setJobAlertsOn(ny.id, false);
    const rl = recorder();
    await runAlertSlice(0, {
      budgetMs: 60_000,
      now: new Date("2026-12-15T15:30:00Z"),
      send: rl.send,
      who: "local",
    });
    expect(to(rl.sent, ny.email)).toHaveLength(0);
  });

  it("is switched on again from now: what came in meanwhile is not sent, what comes after is, and each alert keeps its own rhythm", async () => {
    const m = await member();
    const al = await alert(m.id, { lastSent: "2026-12-01T00:00:00Z" });
    await job({ seen: "2026-12-05T00:00:00Z" });
    await setJobAlertsOn(m.id, false);
    await setJobAlertsOn(m.id, true);
    const on = (await pool.query("SELECT alerts_off_at, alerts_on_since FROM users WHERE id = $1", [m.id])).rows[0];
    expect(on.alerts_off_at).toBeNull();
    expect(on.alerts_on_since).not.toBeNull();
    // last_sent_at is untouched, so a weekly alert still goes on its own weekday
    expect((await pool.query("SELECT last_sent_at FROM job_alerts WHERE id = $1", [al.id])).rows[0].last_sent_at.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    // pretend alerts were switched back on on the 10th: the job seen on the 5th is skipped, one seen on the 12th is sent
    await pool.query("UPDATE users SET alerts_on_since = '2026-12-10T00:00:00Z' WHERE id = $1", [m.id]);
    const r = recorder();
    await runAll({ send: r.send });
    expect(to(r.sent, m.email)).toHaveLength(0);
    await job({ seen: "2026-12-12T00:00:00Z" });
    await runAll({ send: r.send });
    expect(to(r.sent, m.email)).toHaveLength(1);
  });

  it("turning it on when it was already on changes nothing", async () => {
    const m = await member();
    const a = await alert(m.id, { lastSent: "2026-12-10T00:00:00Z" });
    await setJobAlertsOn(m.id, true);
    expect(
      (
        await pool.query("SELECT last_sent_at FROM job_alerts WHERE id = $1", [
          a.id,
        ])
      ).rows[0].last_sent_at.toISOString(),
    ).toBe("2026-12-10T00:00:00.000Z");
  });
});
