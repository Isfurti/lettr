import * as Sentry from "@sentry/nextjs";
import {
  applySubscriptionEvent,
  claimBillingEvent,
  getProSubscription,
  getUserById,
  recordRefund,
  releaseBillingEvent,
  type ProSubscriptionRow,
} from "./db";
import { sendRenewalFailedEmail } from "./email";
import { fetchInvoiceSubscriptionId } from "./razorpay";
import { fulfilSubscriptionCharge, formatMinor } from "./pro-payments";
import { formatProDate } from "./pro-pass";

/**
 * What the Razorpay webhook does with subscription, failed-payment and refund events (task 21):
 *  - a renewal that fails sends the member one email per failed payment, even if Razorpay delivers it twice;
 *  - a status event older than the newest one already applied is ignored, because events arrive out of order and a
 *    late "halted" must not undo a retry that worked;
 *  - a retry that works (subscription.charged) switches the plan back to active and Premium returns;
 *  - a refund Razorpay reports is recorded once.
 * Every function that touches money or sends email is passed in, so the tests can replace it.
 */

type PaymentEntity = {
  id?: string;
  order_id?: string;
  amount?: number;
  currency?: string;
  status?: string;
  invoice_id?: string | null;
  subscription_id?: string | null;
  error_description?: string | null;
};

export type RazorpayEvent = {
  event?: string;
  /** Unix seconds: when Razorpay created the event. */
  created_at?: number;
  payload?: {
    payment?: { entity?: PaymentEntity };
    subscription?: { entity?: { id?: string; status?: string; current_end?: number | null } };
    refund?: { entity?: { id?: string; payment_id?: string; created_at?: number } };
  };
};

export type BillingDeps = {
  sendRenewalFailedEmail: typeof sendRenewalFailedEmail;
  /** False when no email key is set (a preview): the email is skipped rather than failing the webhook. */
  emailConfigured: () => boolean;
  fetchInvoiceSubscriptionId: (invoiceId: string) => Promise<string | null>;
};

const liveDeps: BillingDeps = {
  sendRenewalFailedEmail,
  emailConfigured: () => Boolean(process.env.RESEND_API_KEY),
  fetchInvoiceSubscriptionId,
};

/** What happened, for the tests and the logs. */
export type BillingOutcome =
  | "ignored"
  | "applied"
  | "stale"
  | "charge_recorded"
  | "charge_repeat"
  | "email_sent"
  | "email_repeat"
  | "email_skipped"
  | "email_failed"
  | "refund_recorded"
  | "refund_repeat"
  | "refund_unmatched";

const STATUS_FOR_EVENT: Record<string, string> = {
  "subscription.activated": "active",
  "subscription.pending": "pending",
  "subscription.halted": "halted",
  "subscription.cancelled": "cancelled",
  "subscription.completed": "completed",
};

/** Events whose subscription entity carries the period end that we store. Pending carries nothing we want to store. */
const STORES_PERIOD_END = new Set(["subscription.activated", "subscription.halted", "subscription.cancelled", "subscription.completed"]);

/** Statuses in which a failed payment is a failed renewal (a first checkout that fails has status "created"). */
const RENEWING_STATUSES = new Set(["active", "pending", "halted"]);

export function isBillingEvent(name: string | undefined): boolean {
  return Boolean(name && (name.startsWith("subscription.") || name === "payment.failed" || name === "refund.processed"));
}

export async function handleBillingEvent(event: RazorpayEvent, deps: BillingDeps = liveDeps): Promise<BillingOutcome> {
  const name = event.event ?? "";
  const eventAt = event.created_at ? new Date(event.created_at * 1000) : null;

  if (name === "refund.processed") return handleRefund(event);
  if (name === "payment.failed") return handleFailedPayment(event, deps);
  if (!name.startsWith("subscription.")) return "ignored";

  const sub = event.payload?.subscription?.entity;
  // Subscriptions made outside Lettr aren't ours to handle.
  const ours = sub?.id ? await getProSubscription(sub.id) : undefined;
  if (!sub?.id || !ours) return "ignored";

  if (name === "subscription.charged") {
    const payment = event.payload?.payment?.entity;
    if (!payment?.id || !payment.amount || !payment.currency) return "ignored";
    const recorded = await fulfilSubscriptionCharge({
      subscriptionId: sub.id,
      paymentId: payment.id,
      amount: payment.amount,
      currency: payment.currency,
      currentEnd: sub.current_end ?? null,
      plan: ours.plan_id,
      eventAt,
    });
    return recorded ? "charge_recorded" : "charge_repeat";
  }

  const status = STATUS_FOR_EVENT[name];
  if (!status) return "ignored";
  const end = STORES_PERIOD_END.has(name) && sub.current_end ? new Date(sub.current_end * 1000) : null;
  const applied = await applySubscriptionEvent({ id: sub.id, status, currentEnd: end, eventAt });
  if (!applied) return "stale";

  // A pending event may carry the payment that just failed. Then the email goes from here (once per payment).
  const failed = event.payload?.payment?.entity;
  if (name === "subscription.pending" && failed?.id && failed.status === "failed") {
    return emailFailedRenewal(ours, failed, deps);
  }
  return "applied";
}

async function handleFailedPayment(event: RazorpayEvent, deps: BillingDeps): Promise<BillingOutcome> {
  const payment = event.payload?.payment?.entity;
  if (!payment?.id) return "ignored";
  // Checked before any lookup, so a preview without an email key never fails on a Razorpay call it did not need.
  if (!deps.emailConfigured()) return "email_skipped";
  // A failed renewal payment names its subscription, or only its invoice. Anything else (a one-time order that
  // failed at checkout, where the buyer is looking at the error) gets no email.
  const subscriptionId =
    payment.subscription_id ?? (payment.invoice_id ? await deps.fetchInvoiceSubscriptionId(payment.invoice_id) : null);
  const ours = subscriptionId ? await getProSubscription(subscriptionId) : undefined;
  if (!ours) return "ignored";
  return emailFailedRenewal(ours, payment, deps);
}

async function emailFailedRenewal(sub: ProSubscriptionRow, payment: PaymentEntity, deps: BillingDeps): Promise<BillingOutcome> {
  if (!payment.id || !sub.user_id) return "ignored";
  // Re-read the plan: this event may arrive after others. A failed first payment at checkout (status "created") and a
  // plan that was cancelled or finished get no email.
  const fresh = (await getProSubscription(sub.id)) ?? sub;
  if (!RENEWING_STATUSES.has(fresh.status)) return "ignored";
  if (!deps.emailConfigured()) return "email_skipped";
  const user = await getUserById(sub.user_id);
  if (!user?.email) return "ignored";

  // Written first: only the delivery that inserts the row sends the email.
  const claimId = `renewal-failed:${payment.id}`;
  if (!(await claimBillingEvent({ eventId: claimId, kind: "renewal_failed_email", paymentId: payment.id }))) return "email_repeat";
  try {
    const proUntil = user.pro_until ? new Date(user.pro_until) : null;
    const result = await deps.sendRenewalFailedEmail({
      email: user.email,
      price: formatMinor(payment.amount ?? sub.amount, payment.currency ?? sub.currency),
      reason: payment.error_description,
      premiumDate: proUntil ? formatProDate(proUntil) : null,
      premiumStillRunning: proUntil ? proUntil.getTime() > Date.now() : false,
    });
    if (!result.sent && result.retryable === false) {
      // It will fail the same way every time (a bad address, an unverified sender). The claim stays, so Razorpay is not
      // asked to deliver the event again for nothing.
      Sentry.captureMessage("Renewal-failed email could not be sent and will not be retried", {
        level: "warning",
        extra: { paymentId: payment.id, subscriptionId: sub.id, reason: result.reason },
      });
      return "email_failed";
    }
    if (!result.sent) throw new Error(`Renewal-failed email not sent: ${result.reason ?? "unknown reason"}`);
  } catch (err) {
    // Give the claim back so Razorpay's next delivery tries again (it retries a webhook that answers 500).
    await releaseBillingEvent(claimId);
    throw err;
  }
  return "email_sent";
}

async function handleRefund(event: RazorpayEvent): Promise<BillingOutcome> {
  const refund = event.payload?.refund?.entity;
  const paymentId = refund?.payment_id ?? event.payload?.payment?.entity?.id;
  if (!refund?.id || !paymentId) return "ignored";
  const refundedAt = refund.created_at ? new Date(refund.created_at * 1000) : event.created_at ? new Date(event.created_at * 1000) : new Date();
  const orderId = event.payload?.payment?.entity?.order_id ?? null;
  const result = await recordRefund({ refundId: refund.id, paymentId, orderId, refundedAt });
  if (result === "unmatched") {
    // Not one of ours, or a payment Lettr never recorded: kept in billing_events, and worth a look.
    Sentry.captureMessage("Razorpay refund for a payment Lettr has no record of", { level: "warning", extra: { refundId: refund.id, paymentId, orderId } });
    return "refund_unmatched";
  }
  return result === "recorded" ? "refund_recorded" : "refund_repeat";
}
