import { describe, it, expect, afterAll, beforeEach, afterEach, vi } from "vitest";
import { randomUUID } from "node:crypto";

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));

import pool, { createProSubscription, createUser, getProSubscription, setSubscriptionStatus } from "@/lib/db";
import { currentAmounts, isOldPriceSubscription, retireOldPrices, type RetireDeps } from "@/lib/old-prices";
import { sendOldPlanEndingEmail } from "@/lib/email";
import { REGION_PRICES } from "@/lib/plans";
import { handleBillingEvent } from "@/lib/billing-events";

const users: string[] = [];
const subs: string[] = [];
const mineIds: string[] = [];
afterAll(async () => {
  if (subs.length) await pool.query("DELETE FROM billing_events WHERE event_id = ANY($1)", [subs.flatMap((s) => [`old-price-marked:${s}`, `old-price-notice:${s}`])]);
  if (users.length) await pool.query("DELETE FROM users WHERE id = ANY($1)", [users]);
  await pool.end();
});

/** A member with one renewing plan. */
async function member(o: { plan?: string; amount?: number; currency?: string; status?: string; cancelAtEnd?: boolean; country?: string; proUntilDays?: number } = {}) {
  const id = randomUUID();
  users.push(id);
  mineIds.push(id);
  await createUser({ id, email: `op-${id}@example.com`, passwordHash: "x", countryCode: o.country ?? "IN", pricingTier: "value" });
  if (o.proUntilDays !== undefined) await pool.query("UPDATE users SET plan = 'pro', pro_until = now() + make_interval(days => $2) WHERE id = $1", [id, o.proUntilDays]);
  const subId = `sub_${randomUUID().slice(0, 14)}`;
  subs.push(subId);
  await createProSubscription({ id: subId, userId: id, plan: o.plan ?? "monthly", razorpayPlanId: "plan_old", amount: o.amount ?? 99900, currency: o.currency ?? "INR" });
  await setSubscriptionStatus(subId, o.status ?? "active");
  if (o.cancelAtEnd) await pool.query("UPDATE pro_subscriptions SET cancel_at_cycle_end = true WHERE id = $1", [subId]);
  return { id, subId, email: `op-${id}@example.com` };
}

function deps(over: Partial<RetireDeps> = {}) {
  const calls = { atEnd: [] as string[], now: [] as string[], emails: [] as Parameters<RetireDeps["sendEmail"]>[0][] };
  const d: RetireDeps = {
    cancelAtCycleEnd: async (id) => void calls.atEnd.push(id),
    cancelNow: async (id) => void calls.now.push(id),
    status: async () => "active",
    sendEmail: async (p) => {
      calls.emails.push(p);
      return { sent: true };
    },
    ...over,
  };
  return { d, calls };
}

/** Only this test's members count: other test files' rows may be in the shared test database. */
const mine = (ids: string[]) => (calls: ReturnType<typeof deps>["calls"]) => ({
  atEnd: calls.atEnd.filter((s) => ids.includes(s)),
  now: calls.now.filter((s) => ids.includes(s)),
});

/** Runs the job for this file's members only: other test files share the database. */
const retire = (o: Parameters<typeof retireOldPrices>[0]) => retireOldPrices({ userIds: mineIds, ...o });

beforeEach(() => vi.stubEnv("RESEND_API_KEY", ""));
afterEach(() => vi.unstubAllEnvs());

describe("which plans count as old", () => {
  it("knows every price on sale, per currency (three USD regions, three prices)", () => {
    expect(currentAmounts("monthly", "INR")).toEqual(new Set([146000]));
    expect(currentAmounts("quarter", "INR")).toEqual(new Set([349000]));
    expect(currentAmounts("monthly", "USD")).toEqual(new Set([2560, 1210, 670]));
    expect(currentAmounts("yearly", "INR").size).toBe(0);
  });

  it("calls a yearly plan, and any monthly or 3-month plan at another amount, old", () => {
    expect(isOldPriceSubscription({ plan_id: "yearly", amount: 329900, currency: "INR" })).toBe(true);
    expect(isOldPriceSubscription({ plan_id: "monthly", amount: 99900, currency: "INR" })).toBe(true);
    expect(isOldPriceSubscription({ plan_id: "quarter", amount: 349000, currency: "INR" })).toBe(false);
    expect(isOldPriceSubscription({ plan_id: "monthly", amount: 1210, currency: "USD" })).toBe(false);
    expect(isOldPriceSubscription({ plan_id: "monthly", amount: 100, currency: "XYZ" })).toBe(true);
  });

  it("every price on sale is a current price", () => {
    for (const p of Object.values(REGION_PRICES)) {
      expect(isOldPriceSubscription({ plan_id: "monthly", amount: Math.round(p.monthly * 100), currency: p.currency })).toBe(false);
      expect(isOldPriceSubscription({ plan_id: "quarter", amount: Math.round(p.quarter * 100), currency: p.currency })).toBe(false);
    }
  });
});

describe("retiring the old prices", () => {
  it("a dry run counts and changes nothing", async () => {
    const m = await member();
    const { d, calls } = deps();
    const r = await retire({ dryRun: true, deps: d });
    expect(r.dryRun).toBe(true);
    expect(r.found).toBeGreaterThanOrEqual(1);
    expect(Object.keys(r.byPrice).some((k) => k === "monthly INR 999")).toBe(true);
    expect(calls.atEnd).toEqual([]);
    expect(calls.emails).toEqual([]);
    expect((await getProSubscription(m.subId))?.cancel_at_cycle_end).toBe(false);
  });

  it("sets an active old plan to end at its renewal date, emails the member once, and does nothing on a second run", async () => {
    const m = await member({ proUntilDays: 20, amount: 99900 });
    const first = deps();
    const r1 = await retire({ dryRun: false, deps: first.d });
    expect(mine([m.subId])(first.calls).atEnd).toEqual([m.subId]);
    expect((await getProSubscription(m.subId))?.cancel_at_cycle_end).toBe(true);
    expect(r1.markedAtCycleEnd).toBeGreaterThanOrEqual(1);
    const mail = first.calls.emails.filter((e) => e.email === m.email);
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ monthly: "₹1,460", premiumUntil: expect.stringMatching(/20\d\d$/), taxNote: "Prices include GST." });

    const second = deps();
    await retire({ dryRun: false, deps: second.d });
    expect(mine([m.subId])(second.calls).atEnd).toEqual([]);
    expect(second.calls.emails.filter((e) => e.email === m.email)).toHaveLength(0);
  });

  it("stops a plan whose renewal failed now, because Razorpay is still retrying it at the old price", async () => {
    const m = await member({ status: "pending", proUntilDays: -1 });
    const { d, calls } = deps();
    await retire({ dryRun: false, deps: d });
    expect(mine([m.subId])(calls)).toEqual({ atEnd: [], now: [m.subId] });
    expect((await getProSubscription(m.subId))?.status).toBe("cancelled");
    const mail = calls.emails.filter((e) => e.email === m.email);
    expect(mail).toHaveLength(1);
    expect(mail[0].premiumUntil).toBeNull(); // Premium had already ended
  });

  it("leaves plans at a current price and plans the member already set to stop alone", async () => {
    const current = await member({ amount: 146000 });
    const already = await member({ cancelAtEnd: true });
    const { d, calls } = deps();
    await retire({ dryRun: false, deps: d });
    const touched = [...calls.atEnd, ...calls.now];
    for (const m of [current, already]) {
      expect(touched).not.toContain(m.subId);
      expect(calls.emails.some((e) => e.email === m.email)).toBe(false);
    }
  });

  it("cancels a halted old-price plan now, with no email, and leaves a halted plan at a current price alone", async () => {
    const old = await member({ status: "halted" });
    const current = await member({ status: "halted", amount: 146000 });
    const { d, calls } = deps();
    const r = await retire({ dryRun: false, deps: d });
    expect(r.halted).toBeGreaterThanOrEqual(1);
    expect(mine([old.subId, current.subId])(calls)).toEqual({ atEnd: [], now: [old.subId] });
    expect((await getProSubscription(old.subId))?.status).toBe("cancelled");
    expect((await getProSubscription(current.subId))?.status).toBe("halted");
    expect(calls.emails.some((e) => e.email === old.email)).toBe(false);
  });

  it("a halted plan Razorpay has already stopped is marked cancelled; one Razorpay refuses is listed as failed", async () => {
    const stopped = await member({ status: "halted" });
    const stuck = await member({ status: "halted" });
    const { d } = deps({
      cancelNow: async (id) => { throw new Error("nope " + id); },
      status: async (id) => (id === stopped.subId ? "cancelled" : "halted"),
    });
    const r = await retire({ dryRun: false, deps: d });
    expect((await getProSubscription(stopped.subId))?.status).toBe("cancelled");
    expect((await getProSubscription(stuck.subId))?.status).toBe("halted");
    expect(r.failedIds).toContain(stuck.subId);
    expect(r.failedIds).not.toContain(stopped.subId);
  });

  it("remembers the notice together with the stop, so a stopped plan always gets its email", async () => {
    const m = await member();
    const { d } = deps({ sendEmail: async () => ({ sent: false, reason: "down", retryable: true }) });
    await retire({ dryRun: false, deps: d });
    const marker = await pool.query("SELECT 1 FROM billing_events WHERE event_id = $1", [`old-price-marked:${m.subId}`]);
    expect(marker.rowCount).toBe(1);
    expect((await getProSubscription(m.subId))?.cancel_at_cycle_end).toBe(true);
  });

  it("the dry run shows what it will leave alone, and the price in whole currency units", async () => {
    await member({ status: "halted" });
    await member({ status: "created" });
    await member({ amount: 99900 });
    const r = await retire({ dryRun: true });
    expect(r.halted).toBeGreaterThanOrEqual(1); // a dry run counts the halted plans it would cancel
    expect(r.notTouched.created).toBeGreaterThanOrEqual(1);
    expect(r.byPrice["monthly INR 999"]).toBeGreaterThanOrEqual(1);
  });

  it("lists the plans that failed, by id", async () => {
    const m = await member();
    const { d } = deps({ cancelAtCycleEnd: async () => { throw new Error("nope"); } });
    const r = await retire({ dryRun: false, deps: d });
    expect(r.failedIds).toContain(m.subId);
  });

  it("a yearly plan is retired whatever its amount", async () => {
    const m = await member({ plan: "yearly", amount: 329900 });
    const { d, calls } = deps();
    await retire({ dryRun: false, deps: d });
    expect(calls.atEnd).toContain(m.subId);
  });

  it("when Razorpay refuses, nothing is marked and nobody is emailed, and the next run finishes the job", async () => {
    const m = await member();
    const bad = deps({ cancelAtCycleEnd: async () => { throw new Error("Razorpay is down"); } });
    const r1 = await retire({ dryRun: false, deps: bad.d });
    expect(r1.failed).toBeGreaterThanOrEqual(1);
    expect((await getProSubscription(m.subId))?.cancel_at_cycle_end).toBe(false);
    expect(bad.calls.emails.some((e) => e.email === m.email)).toBe(false);

    const good = deps();
    await retire({ dryRun: false, deps: good.d });
    expect(good.calls.atEnd).toContain(m.subId);
    expect(good.calls.emails.filter((e) => e.email === m.email)).toHaveLength(1);
  });

  it("a plan Razorpay already stopped is corrected here and the member is not emailed", async () => {
    const m = await member();
    const { d, calls } = deps({ cancelAtCycleEnd: async () => { throw new Error("already cancelled"); }, status: async () => "cancelled" });
    await retire({ dryRun: false, deps: d });
    expect((await getProSubscription(m.subId))?.status).toBe("cancelled");
    expect(calls.emails.some((e) => e.email === m.email)).toBe(false);
  });

  it("if the email fails, the plan is not stopped twice and the next run sends that one email", async () => {
    const m = await member();
    const bad = deps({ sendEmail: async () => ({ sent: false, reason: "Resend returned 500", retryable: true }) });
    const r1 = await retire({ dryRun: false, deps: bad.d });
    expect(r1.failed).toBeGreaterThanOrEqual(1);
    expect(bad.calls.atEnd).toContain(m.subId);

    const good = deps();
    await retire({ dryRun: false, deps: good.d });
    expect(good.calls.atEnd).not.toContain(m.subId);
    expect(good.calls.emails.filter((e) => e.email === m.email)).toHaveLength(1);
    const again = deps();
    await retire({ dryRun: false, deps: again.d });
    expect(again.calls.emails.some((e) => e.email === m.email)).toBe(false);
  });

  it("two runs at once never email the same member twice", async () => {
    const m = await member();
    const a = deps();
    const b = deps();
    await Promise.all([retire({ dryRun: false, deps: a.d }), retire({ dryRun: false, deps: b.d })]);
    const sent = [...a.calls.emails, ...b.calls.emails].filter((e) => e.email === m.email);
    expect(sent).toHaveLength(1);
  });

  it("stops early when the time budget is used, and a later run carries on", async () => {
    const m = await member();
    let t = 0;
    const { d, calls } = deps();
    const r = await retire({ dryRun: false, deps: d, clock: () => (t += 200_000) });
    expect(r.stoppedEarly).toBe(true);
    expect(calls.atEnd).not.toContain(m.subId);
    const next = deps();
    await retire({ dryRun: false, deps: next.d });
    expect(next.calls.atEnd).toContain(m.subId);
  });
});

describe("old plan ids stay known to the payment handler", () => {
  it("still records a charge Razorpay sends for a retired old-price plan, and still applies its closing events", async () => {
    const m = await member({ amount: 99900 });
    const { d } = deps();
    await retire({ dryRun: false, deps: d });
    const end = Math.floor((Date.now() + 30 * 86_400_000) / 1000);
    const t = Math.floor(Date.now() / 1000) - 1000;
    const handlerDeps = { sendRenewalFailedEmail: async () => ({ sent: true }), emailConfigured: () => false, fetchInvoiceSubscriptionId: async () => null };
    const charged = await handleBillingEvent(
      {
        event: "subscription.charged",
        created_at: t,
        payload: {
          subscription: { entity: { id: m.subId, status: "active", current_end: end } },
          payment: { entity: { id: `pay_${randomUUID().slice(0, 12)}`, amount: 99900, currency: "INR", status: "captured" } },
        },
      },
      handlerDeps
    );
    expect(charged).toBe("charge_recorded");
    const sub = await getProSubscription(m.subId);
    expect(sub?.cancel_at_cycle_end).toBe(true);
    const done = await handleBillingEvent({ event: "subscription.completed", created_at: t + 5, payload: { subscription: { entity: { id: m.subId, status: "completed", current_end: end } } } }, handlerDeps);
    expect(done).not.toBe("ignored");
    expect((await getProSubscription(m.subId))?.status).toBe("completed");
  });
});

describe("the email", () => {
  const send = async (p: Partial<Parameters<typeof sendOldPlanEndingEmail>[0]>) => {
    const fetchMock = vi.fn(async (_u: string, init: { body: string }) => ({ ok: true, status: 200, json: async () => ({ id: "e" }), _body: JSON.parse(init.body) }));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("RESEND_API_KEY", "re_test");
    await sendOldPlanEndingEmail({ email: "a@example.com", premiumUntil: "5 Jan 2027", monthly: "₹1,460", quarter: "₹3,490", taxNote: "Prices include GST.", ...p });
    return JSON.parse((fetchMock.mock.calls[0][1] as { body: string }).body).text as string;
  };
  afterEach(() => vi.unstubAllGlobals());

  it("says the plan will not renew, until when Premium runs, that a new plan opens after that date, and the new prices", async () => {
    const text = await send({});
    expect(text).toContain("will not renew");
    expect(text).toContain("keeps running until 5 Jan 2027");
    expect(text).toContain("after 5 Jan 2027");
    expect(text).toContain("Monthly: ₹1,460");
    expect(text).toContain("3 months: ₹3,490");
    expect(text).toContain("Prices include GST.");
    expect(text).not.toContain("You will not be charged again for it. Nothing");
  });

  it("when Premium has already ended, says so and does not promise a date", async () => {
    const text = await send({ premiumUntil: null, taxNote: null });
    expect(text).toContain("Your account is on the free plan");
    expect(text).not.toContain("keeps running");
    expect(text).not.toContain("GST");
  });
});

describe("the release-day route", () => {
  const call = async (secret: string | null, qs = "") => {
    const mod = await import("@/app/api/cron/retire-old-prices/route");
    return mod.GET(new Request(`https://x.test/api/cron/retire-old-prices${qs}`, { headers: secret ? { authorization: `Bearer ${secret}` } : {} }));
  };

  it("refuses everyone without the secret, and everyone when no secret is set", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    expect((await call(null)).status).toBe(401);
    expect((await call("wrong")).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "");
    expect((await call("")).status).toBe(401);
  });

  it("acting needs keys that match the environment and the number from a dry run", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    const m = await member();
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_abc");
    expect((await call("s3cret", "?run=1&confirm=1")).status).toBe(409); // test keys on production
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_live_abc");
    expect((await call("s3cret", "?run=1&confirm=1")).status).toBe(409); // live keys on a preview
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_abc");
    const wrong = await call("s3cret", "?run=1&confirm=-5");
    expect(wrong.status).toBe(409);
    expect((await wrong.json()).error).toContain("confirm");
    expect((await getProSubscription(m.subId))?.cancel_at_cycle_end).toBe(false);
  });

  it("only counts unless ?run=1 is added", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    const m = await member();
    const res = await call("s3cret");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, dryRun: true });
    expect((await getProSubscription(m.subId))?.cancel_at_cycle_end).toBe(false);
  });
});
