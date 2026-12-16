import { describe, it, expect, afterAll, beforeEach, afterEach, vi } from "vitest";
import { randomUUID } from "node:crypto";

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));

import pool, { createProSubscription, createUser, getProSubscription, setSubscriptionStatus } from "@/lib/db";
import { currentAmounts, isOldPriceSubscription, retireOldPrices, type RetireDeps } from "@/lib/old-prices";
import { REGION_PRICES } from "@/lib/plans";
import { handleBillingEvent } from "@/lib/billing-events";

const users: string[] = [];
const subs: string[] = [];
afterAll(async () => {
  if (subs.length) await pool.query("DELETE FROM billing_events WHERE event_id = ANY($1)", [subs.flatMap((s) => [`old-price-marked:${s}`, `old-price-notice:${s}`])]);
  if (users.length) await pool.query("DELETE FROM users WHERE id = ANY($1)", [users]);
  await pool.end();
});

/** A member with one renewing plan. */
async function member(o: { plan?: string; amount?: number; currency?: string; status?: string; cancelAtEnd?: boolean; country?: string; proUntilDays?: number } = {}) {
  const id = randomUUID();
  users.push(id);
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
    const r = await retireOldPrices({ dryRun: true, deps: d });
    expect(r.dryRun).toBe(true);
    expect(r.found).toBeGreaterThanOrEqual(1);
    expect(Object.keys(r.byPrice).some((k) => k === "monthly INR 99900")).toBe(true);
    expect(calls.atEnd).toEqual([]);
    expect(calls.emails).toEqual([]);
    expect((await getProSubscription(m.subId))?.cancel_at_cycle_end).toBe(false);
  });

  it("sets an active old plan to end at its renewal date, emails the member once, and does nothing on a second run", async () => {
    const m = await member({ proUntilDays: 20, amount: 99900 });
    const first = deps();
    const r1 = await retireOldPrices({ dryRun: false, deps: first.d });
    expect(mine([m.subId])(first.calls).atEnd).toEqual([m.subId]);
    expect((await getProSubscription(m.subId))?.cancel_at_cycle_end).toBe(true);
    expect(r1.markedAtCycleEnd).toBeGreaterThanOrEqual(1);
    const mail = first.calls.emails.filter((e) => e.email === m.email);
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ monthly: "₹1,460", premiumUntil: expect.stringMatching(/20\d\d$/), taxNote: "Prices include GST." });

    const second = deps();
    await retireOldPrices({ dryRun: false, deps: second.d });
    expect(mine([m.subId])(second.calls).atEnd).toEqual([]);
    expect(second.calls.emails.filter((e) => e.email === m.email)).toHaveLength(0);
  });

  it("stops a plan whose renewal failed now, because Razorpay is still retrying it at the old price", async () => {
    const m = await member({ status: "pending", proUntilDays: -1 });
    const { d, calls } = deps();
    await retireOldPrices({ dryRun: false, deps: d });
    expect(mine([m.subId])(calls)).toEqual({ atEnd: [], now: [m.subId] });
    expect((await getProSubscription(m.subId))?.status).toBe("cancelled");
    const mail = calls.emails.filter((e) => e.email === m.email);
    expect(mail).toHaveLength(1);
    expect(mail[0].premiumUntil).toBeNull(); // Premium had already ended
  });

  it("leaves plans at a current price, plans the member already set to stop, and halted plans alone", async () => {
    const current = await member({ amount: 146000 });
    const already = await member({ cancelAtEnd: true });
    const halted = await member({ status: "halted" });
    const { d, calls } = deps();
    await retireOldPrices({ dryRun: false, deps: d });
    const touched = [...calls.atEnd, ...calls.now];
    for (const m of [current, already, halted]) {
      expect(touched).not.toContain(m.subId);
      expect(calls.emails.some((e) => e.email === m.email)).toBe(false);
    }
  });

  it("a yearly plan is retired whatever its amount", async () => {
    const m = await member({ plan: "yearly", amount: 329900 });
    const { d, calls } = deps();
    await retireOldPrices({ dryRun: false, deps: d });
    expect(calls.atEnd).toContain(m.subId);
  });

  it("when Razorpay refuses, nothing is marked and nobody is emailed, and the next run finishes the job", async () => {
    const m = await member();
    const bad = deps({ cancelAtCycleEnd: async () => { throw new Error("Razorpay is down"); } });
    const r1 = await retireOldPrices({ dryRun: false, deps: bad.d });
    expect(r1.failed).toBeGreaterThanOrEqual(1);
    expect((await getProSubscription(m.subId))?.cancel_at_cycle_end).toBe(false);
    expect(bad.calls.emails.some((e) => e.email === m.email)).toBe(false);

    const good = deps();
    await retireOldPrices({ dryRun: false, deps: good.d });
    expect(good.calls.atEnd).toContain(m.subId);
    expect(good.calls.emails.filter((e) => e.email === m.email)).toHaveLength(1);
  });

  it("a plan Razorpay already stopped is corrected here and the member is not emailed", async () => {
    const m = await member();
    const { d, calls } = deps({ cancelAtCycleEnd: async () => { throw new Error("already cancelled"); }, status: async () => "cancelled" });
    await retireOldPrices({ dryRun: false, deps: d });
    expect((await getProSubscription(m.subId))?.status).toBe("cancelled");
    expect(calls.emails.some((e) => e.email === m.email)).toBe(false);
  });

  it("if the email fails, the plan is not stopped twice and the next run sends that one email", async () => {
    const m = await member();
    const bad = deps({ sendEmail: async () => ({ sent: false, reason: "Resend returned 500", retryable: true }) });
    const r1 = await retireOldPrices({ dryRun: false, deps: bad.d });
    expect(r1.failed).toBeGreaterThanOrEqual(1);
    expect(bad.calls.atEnd).toContain(m.subId);

    const good = deps();
    await retireOldPrices({ dryRun: false, deps: good.d });
    expect(good.calls.atEnd).not.toContain(m.subId);
    expect(good.calls.emails.filter((e) => e.email === m.email)).toHaveLength(1);
    const again = deps();
    await retireOldPrices({ dryRun: false, deps: again.d });
    expect(again.calls.emails.some((e) => e.email === m.email)).toBe(false);
  });

  it("two runs at once never email the same member twice", async () => {
    const m = await member();
    const a = deps();
    const b = deps();
    await Promise.all([retireOldPrices({ dryRun: false, deps: a.d }), retireOldPrices({ dryRun: false, deps: b.d })]);
    const sent = [...a.calls.emails, ...b.calls.emails].filter((e) => e.email === m.email);
    expect(sent).toHaveLength(1);
  });

  it("stops early when the time budget is used, and a later run carries on", async () => {
    const m = await member();
    let t = 0;
    const { d, calls } = deps();
    const r = await retireOldPrices({ dryRun: false, deps: d, clock: () => (t += 200_000) });
    expect(r.stoppedEarly).toBe(true);
    expect(calls.atEnd).not.toContain(m.subId);
    const next = deps();
    await retireOldPrices({ dryRun: false, deps: next.d });
    expect(next.calls.atEnd).toContain(m.subId);
  });
});

describe("old plan ids stay known to the payment handler", () => {
  it("still records a charge Razorpay sends for a retired old-price plan, and still applies its closing events", async () => {
    const m = await member({ amount: 99900 });
    const { d } = deps();
    await retireOldPrices({ dryRun: false, deps: d });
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

  it("only counts unless ?run=1 is added", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    const m = await member();
    const res = await call("s3cret");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, dryRun: true });
    expect((await getProSubscription(m.subId))?.cancel_at_cycle_end).toBe(false);
  });
});
