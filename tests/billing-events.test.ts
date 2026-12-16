import { describe, it, expect, afterAll, afterEach, beforeEach, vi } from "vitest";
import { createHmac, randomUUID } from "node:crypto";

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));

import pool, {
  createProSubscription,
  createUser,
  expireLapsedPro,
  getProSubscription,
  getUserById,
  setSubscriptionStatus,
  getActiveSubscriptionForUser,
  listProEndingSoon,
  recordSubscriptionCharge,
  createPaymentRecord,
  applySubscriptionEvent,
} from "@/lib/db";
import { handleBillingEvent, type BillingDeps, type RazorpayEvent } from "@/lib/billing-events";
import { endOfIndiaDay } from "@/lib/pro-pass";
import { POST as webhook } from "@/app/api/billing/webhook/route";

afterAll(async () => {
  await pool.end();
});

beforeEach(() => {
  vi.stubEnv("RESEND_API_KEY", "");
  vi.stubEnv("COMPANY_GSTIN", "off");
  vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "hook_secret");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const DAY = 86_400_000;
/** Event times: whole seconds, a base in the past plus a step, so the order of events in a test is explicit. */
const BASE = Math.floor(Date.now() / 1000) - 100_000;
const at = (step: number) => BASE + step;
const daysFromNow = (n: number) => Math.floor((Date.now() + n * DAY) / 1000);

/** A member with a renewing plan that Razorpay knows as `subId`. */
async function member(opts: { plan?: string; status?: string } = {}) {
  const id = randomUUID();
  await createUser({ id, email: `be-${id}@example.com`, passwordHash: "x", countryCode: "IN", pricingTier: "value" });
  const subId = `sub_${randomUUID().slice(0, 14)}`;
  await createProSubscription({ id: subId, userId: id, plan: opts.plan ?? "monthly", razorpayPlanId: "plan_x", amount: 146000, currency: "INR" });
  if (opts.status) await setSubscriptionStatus(subId, opts.status);
  return { id, subId };
}

const subEntity = (subId: string, currentEnd?: number) => ({ id: subId, status: "active", current_end: currentEnd ?? null });

const charged = (subId: string, step: number, currentEnd: number, paymentId = `pay_${randomUUID().slice(0, 12)}`): RazorpayEvent => ({
  event: "subscription.charged",
  created_at: at(step),
  payload: {
    subscription: { entity: subEntity(subId, currentEnd) },
    payment: { entity: { id: paymentId, amount: 146000, currency: "INR", status: "captured" } },
  },
});

const statusEvent = (name: string, subId: string, step: number): RazorpayEvent => ({
  event: name,
  created_at: at(step),
  payload: { subscription: { entity: subEntity(subId) } },
});

const paymentFailed = (subId: string | null, step: number, paymentId: string, extra: Record<string, unknown> = {}): RazorpayEvent => ({
  event: "payment.failed",
  created_at: at(step),
  payload: {
    payment: {
      entity: {
        id: paymentId,
        amount: 146000,
        currency: "INR",
        status: "failed",
        error_description: "Your card has insufficient funds",
        ...(subId ? { subscription_id: subId } : {}),
        ...extra,
      },
    },
  },
});

type Failed = Parameters<BillingDeps["sendRenewalFailedEmail"]>[0];
function deps(over: Partial<BillingDeps> = {}) {
  const sent: Failed[] = [];
  const d: BillingDeps = {
    sendRenewalFailedEmail: async (p) => {
      sent.push(p);
      return { sent: true };
    },
    emailConfigured: () => true,
    fetchInvoiceSubscriptionId: async () => null,
    ...over,
  };
  return { d, sent };
}

/** The plan has been paid once and its period ended yesterday, so Premium has lapsed to Free. */
async function lapsedMember(opts: { plan?: string } = {}) {
  const m = await member(opts);
  await handleBillingEvent(charged(m.subId, 1, daysFromNow(-1)), deps().d);
  await pool.query("UPDATE users SET pro_until = now() - interval '1 hour' WHERE id = $1", [m.id]);
  await expireLapsedPro();
  expect((await getUserById(m.id))?.plan).toBe("free");
  return m;
}

describe("Premium ends on its end date, in India time", () => {
  it("is the last moment of that day, whatever the time of day", () => {
    // 15 Jan 2027, 10:30 in India (05:00 UTC) and 23:30 in India (18:00 UTC) both end at 23:59:59.999 in India
    expect(endOfIndiaDay(new Date("2027-01-15T05:00:00Z")).toISOString()).toBe("2027-01-15T18:29:59.999Z");
    expect(endOfIndiaDay(new Date("2027-01-15T18:00:00Z")).toISOString()).toBe("2027-01-15T18:29:59.999Z");
    // 00:00 in India on 16 Jan is already the 16th
    expect(endOfIndiaDay(new Date("2027-01-15T18:30:00Z")).toISOString()).toBe("2027-01-16T18:29:59.999Z");
  });

  it("sets Premium's end to the end of the paid period's last day, with no grace days", async () => {
    const m = await member();
    const end = daysFromNow(30);
    await handleBillingEvent(charged(m.subId, 1, end), deps().d);
    const user = await getUserById(m.id);
    expect(new Date(user!.pro_until!).toISOString()).toBe(endOfIndiaDay(new Date(end * 1000)).toISOString());
  });
});

describe("a failed renewal", () => {
  it("sends one email per failed payment, with the reason and Premium's end date", async () => {
    const m = await member({ status: "active" });
    await handleBillingEvent(charged(m.subId, 1, daysFromNow(2)), deps().d);
    const { d, sent } = deps();
    const results = [];
    for (const [i, pay] of ["pay_a1", "pay_a2", "pay_a3", "pay_a4"].entries()) {
      results.push(await handleBillingEvent(paymentFailed(m.subId, 10 + i, `${pay}_${m.subId}`), d));
    }
    expect(results).toEqual(["email_sent", "email_sent", "email_sent", "email_sent"]);
    expect(sent).toHaveLength(4);
    expect(sent[0].email).toBe(`be-${m.id}@example.com`);
    expect(sent[0].price).toBe("₹1,460");
    expect(sent[0].reason).toBe("Your card has insufficient funds");
    expect(sent[0].premiumStillRunning).toBe(true);
    expect(sent[0].premiumDate).toBeTruthy();
  });

  it("sends one email even if Razorpay delivers the same failed payment twice", async () => {
    const m = await member({ status: "active" });
    const { d, sent } = deps();
    const event = paymentFailed(m.subId, 10, `pay_dup_${m.subId}`);
    expect(await handleBillingEvent(event, d)).toBe("email_sent");
    expect(await handleBillingEvent(event, d)).toBe("email_repeat");
    expect(await handleBillingEvent(event, d)).toBe("email_repeat");
    expect(sent).toHaveLength(1);
    const rows = await pool.query("SELECT kind FROM billing_events WHERE payment_id = $1", [`pay_dup_${m.subId}`]);
    expect(rows.rows).toEqual([{ kind: "renewal_failed_email" }]);
  });

  it("sends one email when both subscription.pending and payment.failed report the same payment", async () => {
    const m = await member({ status: "active" });
    const { d, sent } = deps();
    const payId = `pay_both_${m.subId}`;
    const pending: RazorpayEvent = {
      event: "subscription.pending",
      created_at: at(10),
      payload: { subscription: { entity: subEntity(m.subId) }, payment: { entity: { id: payId, amount: 146000, currency: "INR", status: "failed" } } },
    };
    expect(await handleBillingEvent(pending, d)).toBe("email_sent");
    expect(await handleBillingEvent(paymentFailed(m.subId, 10, payId), d)).toBe("email_repeat");
    expect(sent).toHaveLength(1);
    expect((await getProSubscription(m.subId))?.status).toBe("pending");
  });

  it("marks the plan pending without an email when the pending event names no payment", async () => {
    const m = await member({ status: "active" });
    const { d, sent } = deps();
    expect(await handleBillingEvent(statusEvent("subscription.pending", m.subId, 10), d)).toBe("applied");
    expect(sent).toHaveLength(0);
    expect((await getProSubscription(m.subId))?.status).toBe("pending");
  });

  it("finds the plan through the invoice when the failed payment names only its invoice", async () => {
    const m = await member({ status: "active" });
    const lookups: string[] = [];
    const { d, sent } = deps({
      fetchInvoiceSubscriptionId: async (invoice) => {
        lookups.push(invoice);
        return m.subId;
      },
    });
    const event = paymentFailed(null, 10, `pay_inv_${m.subId}`, { invoice_id: "inv_123" });
    expect(await handleBillingEvent(event, d)).toBe("email_sent");
    expect(lookups).toEqual(["inv_123"]);
    expect(sent).toHaveLength(1);
  });

  it("sends nothing for payments that are not renewals of a Lettr plan", async () => {
    const m = await member({ status: "active" });
    const { d, sent } = deps();
    // a one-time order that failed at checkout: no subscription, no invoice
    expect(await handleBillingEvent(paymentFailed(null, 10, "pay_order_fail", { order_id: "order_1" }), d)).toBe("ignored");
    // an invoice that belongs to no subscription
    expect(await handleBillingEvent(paymentFailed(null, 11, "pay_inv_none", { invoice_id: "inv_x" }), d)).toBe("ignored");
    // a subscription Lettr does not know
    expect(await handleBillingEvent(paymentFailed("sub_not_ours", 12, "pay_other"), d)).toBe("ignored");
    // the first payment of a plan failing at checkout: the buyer is looking at the error
    const fresh = await member({ status: "created" });
    expect(await handleBillingEvent(paymentFailed(fresh.subId, 13, `pay_first_${fresh.subId}`), d)).toBe("ignored");
    // a plan that was cancelled
    await setSubscriptionStatus(m.subId, "cancelled");
    expect(await handleBillingEvent(paymentFailed(m.subId, 14, `pay_cancelled_${m.subId}`), d)).toBe("ignored");
    expect(sent).toHaveLength(0);
  });

  it("tries the email again on the next delivery when it could not be sent", async () => {
    const m = await member({ status: "active" });
    const event = paymentFailed(m.subId, 10, `pay_retry_${m.subId}`);
    const down = deps({ sendRenewalFailedEmail: async () => ({ sent: false, reason: "Resend returned 500" }) });
    await expect(handleBillingEvent(event, down.d)).rejects.toThrow(/not sent/);
    const up = deps();
    expect(await handleBillingEvent(event, up.d)).toBe("email_sent");
    expect(up.sent).toHaveLength(1);
  });

  it("a permanent send failure (bad address, unverified sender) is not retried: no error back to Razorpay, and no second try", async () => {
    const m = await member({ status: "active" });
    const event = paymentFailed(m.subId, 10, `pay_perm_${m.subId}`);
    const bad = deps({ sendRenewalFailedEmail: async () => ({ sent: false, reason: "Resend returned 422", retryable: false }) });
    expect(await handleBillingEvent(event, bad.d)).toBe("email_failed");
    // The claim stays, so a redelivery does not try the same doomed send again.
    const later = deps();
    expect(await handleBillingEvent(event, later.d)).toBe("email_repeat");
    expect(later.sent).toHaveLength(0);
  });

  it("does not look the invoice up when no email key is set", async () => {
    const m = await member({ status: "active" });
    const lookup = vi.fn(async () => m.subId);
    const event = paymentFailed(null, 10, `pay_nokey2_${m.subId}`, { invoice_id: "inv_x" });
    expect(await handleBillingEvent(event, deps({ emailConfigured: () => false, fetchInvoiceSubscriptionId: lookup }).d)).toBe("email_skipped");
    expect(lookup).not.toHaveBeenCalled();
  });

  it("skips the email, and does not use up the claim, when no email key is set (a preview)", async () => {
    const m = await member({ status: "active" });
    const event = paymentFailed(m.subId, 10, `pay_nokey_${m.subId}`);
    expect(await handleBillingEvent(event, deps({ emailConfigured: () => false }).d)).toBe("email_skipped");
    const later = deps();
    expect(await handleBillingEvent(event, later.d)).toBe("email_sent");
  });

  it("brings Premium back when a retry inside the 3 days works, and keeps the original due date", async () => {
    const m = await lapsedMember();
    const { d } = deps();
    await handleBillingEvent(statusEvent("subscription.pending", m.subId, 10), d);
    await handleBillingEvent(paymentFailed(m.subId, 10, `pay_f1_${m.subId}`), d);
    expect((await getUserById(m.id))?.plan).toBe("free");

    const nextEnd = daysFromNow(29);
    await handleBillingEvent(charged(m.subId, 20, nextEnd), d);
    const user = await getUserById(m.id);
    expect(user?.plan).toBe("pro");
    expect(new Date(user!.pro_until!).toISOString()).toBe(endOfIndiaDay(new Date(nextEnd * 1000)).toISOString());
    const sub = await getProSubscription(m.subId);
    expect(sub?.status).toBe("active");
    expect(Math.floor(new Date(sub!.current_end!).getTime() / 1000)).toBe(nextEnd);
  });

  it("stays halted, and Premium stays off, when every retry fails", async () => {
    const m = await lapsedMember();
    const { d, sent } = deps();
    await handleBillingEvent(statusEvent("subscription.pending", m.subId, 10), d);
    for (const [i, p] of ["pay_h1", "pay_h2", "pay_h3", "pay_h4"].entries()) {
      await handleBillingEvent(paymentFailed(m.subId, 10 + i, `${p}_${m.subId}`), d);
    }
    await handleBillingEvent(statusEvent("subscription.halted", m.subId, 14), d);
    expect((await getProSubscription(m.subId))?.status).toBe("halted");
    expect(sent).toHaveLength(4);
    await expireLapsedPro();
    expect((await getUserById(m.id))?.plan).toBe("free");
  });
});

describe("events that arrive out of order", () => {
  it("ignores a late halted event after a retry that worked", async () => {
    const m = await member({ status: "active" });
    const { d } = deps();
    await handleBillingEvent(charged(m.subId, 1, daysFromNow(1)), d);
    await handleBillingEvent(statusEvent("subscription.pending", m.subId, 5), d);
    await handleBillingEvent(charged(m.subId, 9, daysFromNow(30)), d); // the retry that worked
    expect(await handleBillingEvent(statusEvent("subscription.halted", m.subId, 7), d)).toBe("stale"); // sent earlier, arrives later
    expect(await handleBillingEvent(statusEvent("subscription.pending", m.subId, 6), d)).toBe("stale");
    expect((await getProSubscription(m.subId))?.status).toBe("active");
  });

  it("applies two events with the same time in the order they arrive", async () => {
    const m = await member({ status: "active" });
    const { d } = deps();
    await handleBillingEvent(statusEvent("subscription.pending", m.subId, 5), d);
    expect(await handleBillingEvent(statusEvent("subscription.halted", m.subId, 5), d)).toBe("applied");
    expect((await getProSubscription(m.subId))?.status).toBe("halted");
  });

  it("still records the money and the Premium time of a charge that arrives late, without undoing a later halt", async () => {
    const m = await member({ status: "active" });
    const { d } = deps();
    await handleBillingEvent(statusEvent("subscription.halted", m.subId, 30), d);
    const end = daysFromNow(20);
    const payId = `pay_late_${m.subId}`;
    expect(await handleBillingEvent(charged(m.subId, 20, end, payId), d)).toBe("charge_recorded");
    const paid = await pool.query("SELECT status FROM payments WHERE payment_id = $1", [payId]);
    expect(paid.rows[0]?.status).toBe("paid");
    expect(new Date((await getUserById(m.id))!.pro_until!).toISOString()).toBe(endOfIndiaDay(new Date(end * 1000)).toISOString());
    expect((await getProSubscription(m.subId))?.status).toBe("halted");
  });

  it("records a charge once, however often it is delivered", async () => {
    const m = await member({ status: "active" });
    const { d } = deps();
    const event = charged(m.subId, 1, daysFromNow(30));
    expect(await handleBillingEvent(event, d)).toBe("charge_recorded");
    expect(await handleBillingEvent(event, d)).toBe("charge_repeat");
    const rows = await pool.query("SELECT COUNT(*)::int AS n FROM payments WHERE user_id = $1", [m.id]);
    expect(rows.rows[0].n).toBe(1);
  });

  it("lets the last paid charge of an old plan run Premium to the end of its period, then completes", async () => {
    const m = await member({ plan: "yearly", status: "active" });
    const { d } = deps();
    const end = daysFromNow(365);
    await handleBillingEvent(charged(m.subId, 1, end), d);
    await handleBillingEvent(statusEvent("subscription.completed", m.subId, 2), d);
    const user = await getUserById(m.id);
    expect(user?.plan).toBe("pro");
    expect(new Date(user!.pro_until!).toISOString()).toBe(endOfIndiaDay(new Date(end * 1000)).toISOString());
    expect((await getProSubscription(m.subId))?.status).toBe("completed");
  });
});

describe("a pending plan is still a running plan", () => {
  it("can be cancelled and blocks a second plan, and the 'ends soon' email stays off", async () => {
    const m = await member({ status: "active" });
    await handleBillingEvent(charged(m.subId, 1, daysFromNow(2)), deps().d);
    await handleBillingEvent(statusEvent("subscription.pending", m.subId, 5), deps().d);
    expect((await getActiveSubscriptionForUser(m.id))?.id).toBe(m.subId);
    expect((await listProEndingSoon(3)).some((u) => u.id === m.id)).toBe(false);
    // halted has stopped charging: it no longer counts
    await handleBillingEvent(statusEvent("subscription.halted", m.subId, 6), deps().d);
    expect(await getActiveSubscriptionForUser(m.id)).toBeUndefined();
  });
});

describe("an event with no time", () => {
  it("is applied, and leaves the last event time alone", async () => {
    const m = await member({ status: "active" });
    await handleBillingEvent(statusEvent("subscription.halted", m.subId, 20), deps().d);
    const before = (await getProSubscription(m.subId))?.last_event_at;
    expect(before).not.toBeNull();
    const ok = await applySubscriptionEvent({ id: m.subId, status: "active", currentEnd: null, eventAt: null });
    expect(ok).toBe(true);
    const after = await getProSubscription(m.subId);
    expect(after?.status).toBe("active");
    expect(new Date(after!.last_event_at!).getTime()).toBe(new Date(before!).getTime());
  });
});

describe("the checkout and Razorpay's own events for the same charge", () => {
  it("Razorpay's earlier-stamped 'activated' still sets the period end after the checkout confirmed the charge", async () => {
    const m = await member();
    const end = new Date(daysFromNow(30) * 1000);
    // What /api/billing/subscribe/verify does: no event time.
    await recordSubscriptionCharge({
      subscriptionId: m.subId,
      paymentId: `pay_co_${m.subId}`,
      amount: 146000,
      currency: "INR",
      currentEnd: null,
      proUntil: end,
    });
    expect((await getProSubscription(m.subId))?.current_end).toBeNull();
    // Razorpay's event was stamped before our own processing finished: it must still be applied.
    const applied = await handleBillingEvent(
      { event: "subscription.activated", created_at: Math.floor(Date.now() / 1000) - 60, payload: { subscription: { entity: { id: m.subId, status: "active", current_end: Math.floor(end.getTime() / 1000) } } } },
      deps().d
    );
    expect(applied).toBe("applied");
    expect((await getProSubscription(m.subId))?.current_end).not.toBeNull();
  });
});

describe("refunds", () => {
  const refundEvent = (refundId: string, paymentId: string, step: number): RazorpayEvent => ({
    event: "refund.processed",
    created_at: at(step),
    payload: { refund: { entity: { id: refundId, payment_id: paymentId, created_at: at(step) } } },
  });

  it("records a refund once, even if the event arrives twice", async () => {
    const m = await member({ status: "active" });
    const payId = `pay_ref_${m.subId}`;
    await handleBillingEvent(charged(m.subId, 1, daysFromNow(30), payId), deps().d);
    const refundId = `rfnd_${randomUUID().slice(0, 12)}`;
    const event = refundEvent(refundId, payId, 50);
    expect(await handleBillingEvent(event, deps().d)).toBe("refund_recorded");
    expect(await handleBillingEvent(event, deps().d)).toBe("refund_repeat");
    const row = await pool.query("SELECT refund_id, refunded_at FROM payments WHERE payment_id = $1", [payId]);
    expect(row.rows[0].refund_id).toBe(refundId);
    expect(Math.floor(new Date(row.rows[0].refunded_at).getTime() / 1000)).toBe(at(50));
    const events = await pool.query("SELECT COUNT(*)::int AS n FROM billing_events WHERE event_id = $1", [`refund:${refundId}`]);
    expect(events.rows[0].n).toBe(1);
  });

  it("keeps the first refund when a second, different one follows", async () => {
    const m = await member({ status: "active" });
    const payId = `pay_ref2_${m.subId}`;
    await handleBillingEvent(charged(m.subId, 1, daysFromNow(30), payId), deps().d);
    const first = `rfnd_a_${randomUUID().slice(0, 8)}`;
    await handleBillingEvent(refundEvent(first, payId, 50), deps().d);
    await handleBillingEvent(refundEvent(`rfnd_b_${randomUUID().slice(0, 8)}`, payId, 60), deps().d);
    const row = await pool.query("SELECT refund_id FROM payments WHERE payment_id = $1", [payId]);
    expect(row.rows[0].refund_id).toBe(first);
  });

  it("keeps a refund for a payment Lettr has no record of, once, so it is not lost", async () => {
    const refundId = `rfnd_x_${randomUUID().slice(0, 8)}`;
    const event = refundEvent(refundId, `pay_unknown_${randomUUID().slice(0, 8)}`, 50);
    expect(await handleBillingEvent(event, deps().d)).toBe("refund_unmatched");
    expect(await handleBillingEvent(event, deps().d)).toBe("refund_repeat");
    const row = await pool.query("SELECT kind FROM billing_events WHERE event_id = $1", [`refund:${refundId}`]);
    expect(row.rows[0].kind).toBe("refund_unmatched");
  });

  it("does not mark an order's own payment as refunded when a different payment on that order is refunded", async () => {
    const m = await member();
    const orderId = `order_${randomUUID().slice(0, 12)}`;
    const keptPay = `pay_kept_${randomUUID().slice(0, 8)}`;
    await createPaymentRecord({ orderId, userId: m.id, planId: "pass_1m", months: 1, amount: 49900, currency: "INR" });
    await pool.query("UPDATE payments SET payment_id = $2 WHERE order_id = $1", [orderId, keptPay]);
    const refundId = `rfnd_dup_${randomUUID().slice(0, 8)}`;
    const dupPay = `pay_dup_${randomUUID().slice(0, 8)}`;
    const event: RazorpayEvent = {
      event: "refund.processed",
      created_at: at(50),
      payload: { refund: { entity: { id: refundId, payment_id: dupPay, created_at: at(50) } }, payment: { entity: { id: dupPay, order_id: orderId } } },
    };
    expect(await handleBillingEvent(event, deps().d)).toBe("refund_unmatched");
    const row = await pool.query("SELECT refund_id FROM payments WHERE order_id = $1", [orderId]);
    expect(row.rows[0].refund_id).toBeNull();
  });

  it("matches a one-time order by its order id when its payment id was never stored", async () => {
    const m = await member();
    const orderId = `order_${randomUUID().slice(0, 12)}`;
    await createPaymentRecord({ orderId, userId: m.id, planId: "pass_1m", months: 1, amount: 49900, currency: "INR" });
    const refundId = `rfnd_o_${randomUUID().slice(0, 8)}`;
    const event: RazorpayEvent = {
      event: "refund.processed",
      created_at: at(50),
      payload: { refund: { entity: { id: refundId, payment_id: `pay_late_${randomUUID().slice(0, 8)}`, created_at: at(50) } }, payment: { entity: { id: `pay_late_${orderId}`, order_id: orderId } } },
    };
    // the refund entity's payment id is the one Razorpay knows; the payment entity carries the order
    event.payload!.refund!.entity!.payment_id = event.payload!.payment!.entity!.id;
    expect(await handleBillingEvent(event, deps().d)).toBe("refund_recorded");
    const row = await pool.query("SELECT refund_id FROM payments WHERE order_id = $1", [orderId]);
    expect(row.rows[0].refund_id).toBe(refundId);
  });
});

describe("the webhook route", () => {
  const sign = (text: string) => createHmac("sha256", "hook_secret").update(text).digest("hex");
  const deliver = (body: unknown) => {
    const raw = JSON.stringify(body);
    return webhook(new Request("http://localhost/api/billing/webhook", { method: "POST", body: raw, headers: { "x-razorpay-signature": sign(raw) } }));
  };

  it("sends one email for a failed renewal delivered twice, and answers 500 (so Razorpay retries) while email is down", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    const m = await member({ status: "active" });
    let resendStatus = 500;
    const calls: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, body: JSON.parse(String(init.body)) });
        return new Response("{}", { status: resendStatus });
      })
    );
    const event = paymentFailed(m.subId, 10, `pay_route_${m.subId}`);

    expect((await deliver(event)).status).toBe(500); // email down: not lost
    resendStatus = 200;
    expect((await deliver(event)).status).toBe(200);
    expect((await deliver(event)).status).toBe(200); // a repeat
    const sentOk = calls.filter((c) => (c as { url: string }).url.includes("resend"));
    expect(sentOk).toHaveLength(2); // one failed try, one that went through; the repeat sent nothing
    expect((calls[1] as { body: { to: string; subject: string; text: string } }).body.to).toBe(`be-${m.id}@example.com`);
    expect((calls[1] as { body: { subject: string } }).body.subject).toMatch(/didn't go through/);
  });

  it("applies status events through the route", async () => {
    const m = await member({ status: "active" });
    expect((await deliver(statusEvent("subscription.halted", m.subId, 5))).status).toBe(200);
    expect((await getProSubscription(m.subId))?.status).toBe("halted");
  });
});
