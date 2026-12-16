import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Razorpay, called with plain fetch (no SDK). Needs RAZORPAY_KEY_ID and
 * RAZORPAY_KEY_SECRET; the webhook also needs RAZORPAY_WEBHOOK_SECRET.
 * Test keys (rzp_test_...) work the same way, without real money.
 */
const API = "https://api.razorpay.com/v1";

export function razorpayConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
}

/**
 * Prices outside India are in other currencies, which Razorpay only accepts
 * once international payments are approved on the account. Until then only
 * INR checkouts are opened. Set RAZORPAY_INTERNATIONAL=on after approval.
 */
export function currencyAllowed(currency: string, env: Record<string, string | undefined> = process.env): boolean {
  return currency.toUpperCase() === "INR" || env.RAZORPAY_INTERNATIONAL?.trim().toLowerCase() === "on";
}

function credentials() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !secret) throw new Error("RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be set to take payments.");
  return { keyId, secret };
}

export type RazorpayOrder = { id: string; amount: number; currency: string; status: string };

export async function createOrder(params: {
  amount: number;
  currency: string;
  receipt: string;
  notes: Record<string, string>;
}): Promise<RazorpayOrder> {
  const { keyId, secret } = credentials();
  const res = await fetch(`${API}/orders`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${keyId}:${secret}`).toString("base64")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: params.amount,
      currency: params.currency.toUpperCase(),
      receipt: params.receipt.slice(0, 40),
      notes: params.notes,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body?.id) {
    const reason = body?.error?.description ?? `HTTP ${res.status}`;
    throw new Error(`Razorpay couldn't create the order: ${reason}`);
  }
  return body as RazorpayOrder;
}

function safeEqualHex(expected: string, given: string): boolean {
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(given, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Checks the signature Razorpay Checkout hands back after a payment. */
export function verifyPaymentSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
  secret?: string;
}): boolean {
  const secret = params.secret ?? process.env.RAZORPAY_KEY_SECRET;
  if (!secret || !params.signature) return false;
  const expected = createHmac("sha256", secret).update(`${params.orderId}|${params.paymentId}`).digest("hex");
  return safeEqualHex(expected, params.signature);
}

/** Checks the X-Razorpay-Signature header on a webhook against the raw request body. */
export function verifyWebhookSignature(rawBody: string, signature: string | null, secret = process.env.RAZORPAY_WEBHOOK_SECRET): boolean {
  if (!secret || !signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  return safeEqualHex(expected, signature);
}

/* ---------- Subscriptions (every plan renews automatically) ---------- */

/**
 * Plans stay one-time passes until Subscriptions is switched on in the
 * Razorpay dashboard. Then set RAZORPAY_SUBSCRIPTIONS=on in Vercel and every
 * plan renews automatically.
 */
export function subscriptionsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.RAZORPAY_SUBSCRIPTIONS?.trim().toLowerCase() === "on";
}

async function rzp<T>(path: string, init: { method: "GET" | "POST"; body?: unknown }, what: string): Promise<T> {
  const { keyId, secret } = credentials();
  const res = await fetch(`${API}${path}`, {
    method: init.method,
    headers: {
      Authorization: `Basic ${Buffer.from(`${keyId}:${secret}`).toString("base64")}`,
      "Content-Type": "application/json",
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(15_000), // a Razorpay call that hangs must not hold a whole run until the platform kills it
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body?.id) {
    const reason = body?.error?.description ?? `HTTP ${res.status}`;
    throw new Error(`Razorpay couldn't ${what}: ${reason}`);
  }
  return body as T;
}

export type RazorpaySubscription = {
  id: string;
  plan_id: string;
  status: string;
  /** Unix seconds; the end of the period that's been paid for. */
  current_end: number | null;
  /** Razorpay's hosted page for this subscription. On a pending one it is where the customer pays the due amount (on a halted one it only saves a new card, without collecting the missed payment). */
  short_url?: string | null;
  notes?: Record<string, string>;
};

/** A Razorpay plan for one price and period, e.g. $49 every 3 months. */
export async function createRazorpayPlan(params: {
  name: string;
  amount: number;
  currency: string;
  period: "monthly" | "yearly";
  interval: number;
}): Promise<{ id: string }> {
  return rzp<{ id: string }>(
    "/plans",
    {
      method: "POST",
      body: {
        period: params.period,
        interval: params.interval,
        item: { name: params.name, amount: params.amount, currency: params.currency.toUpperCase() },
      },
    },
    "create the plan"
  );
}

/** Starts a subscription on a plan. The first charge happens when the buyer pays in Checkout. */
export async function createSubscription(params: {
  planId: string;
  /** How many charges at most (Razorpay needs a limit); the buyer can cancel any time before that. */
  totalCount: number;
  notes: Record<string, string>;
}): Promise<RazorpaySubscription> {
  return rzp<RazorpaySubscription>(
    "/subscriptions",
    { method: "POST", body: { plan_id: params.planId, total_count: params.totalCount, quantity: 1, customer_notify: 1, notes: params.notes } },
    "create the subscription"
  );
}

export async function fetchSubscription(id: string): Promise<RazorpaySubscription> {
  return rzp<RazorpaySubscription>(`/subscriptions/${encodeURIComponent(id)}`, { method: "GET" }, "load the subscription");
}

/**
 * The subscription an invoice belongs to, or null. A failed renewal payment can name its invoice but not its
 * subscription, so the webhook looks the subscription up here.
 */
export async function fetchInvoiceSubscriptionId(invoiceId: string): Promise<string | null> {
  const invoice = await rzp<{ subscription_id?: string | null }>(
    `/invoices/${encodeURIComponent(invoiceId)}`,
    { method: "GET" },
    "load the invoice"
  );
  return invoice.subscription_id ?? null;
}

/** Stops future charges. Premium keeps running until the end of the period already paid for. */
export async function cancelSubscriptionAtCycleEnd(id: string): Promise<RazorpaySubscription> {
  return rzp<RazorpaySubscription>(
    `/subscriptions/${encodeURIComponent(id)}/cancel`,
    { method: "POST", body: { cancel_at_cycle_end: 1 } },
    "cancel the subscription"
  );
}

/** Stops the subscription now, with no refund. Used when the member's account is deleted, so nothing renews. */
export async function cancelSubscriptionNow(id: string): Promise<RazorpaySubscription> {
  return rzp<RazorpaySubscription>(
    `/subscriptions/${encodeURIComponent(id)}/cancel`,
    { method: "POST", body: { cancel_at_cycle_end: 0 } },
    "cancel the subscription"
  );
}

/** Checks the signature Razorpay Checkout hands back after the first subscription payment. */
export function verifySubscriptionSignature(params: {
  subscriptionId: string;
  paymentId: string;
  signature: string;
  secret?: string;
}): boolean {
  const secret = params.secret ?? process.env.RAZORPAY_KEY_SECRET;
  if (!secret || !params.signature) return false;
  const expected = createHmac("sha256", secret).update(`${params.paymentId}|${params.subscriptionId}`).digest("hex");
  return safeEqualHex(expected, params.signature);
}
