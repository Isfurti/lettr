import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { verifyWebhookSignature } from "@/lib/razorpay";
import { fulfilProPayment } from "@/lib/pro-payments";
import { getPaymentRecord } from "@/lib/db";
import { handleBillingEvent, isBillingEvent, type RazorpayEvent } from "@/lib/billing-events";

/**
 * Razorpay webhook (Razorpay dashboard → Webhooks → this URL, events
 * "order.paid", "payment.captured" and, for auto-renew, "subscription.charged",
 * "subscription.activated", "subscription.pending", "subscription.halted",
 * "subscription.cancelled", "subscription.completed", "payment.failed" and
 * "refund.processed"). Backs up the checkout: if the buyer closed the tab before
 * the checkout confirmed, Premium still switches on. Renewals only ever arrive
 * here. Subscription, failed-payment and refund events are handled in lib/billing-events.ts.
 */
export async function POST(req: Request) {
  const rawBody = await req.text();
  if (!verifyWebhookSignature(rawBody, req.headers.get("x-razorpay-signature"))) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  let event: RazorpayEvent;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (isBillingEvent(event.event)) {
    try {
      await handleBillingEvent(event);
    } catch (err) {
      // 500 makes Razorpay deliver it again, so a renewal or a failed-payment email never gets lost.
      Sentry.captureException(err, { extra: { razorpayEvent: event.event } });
      return NextResponse.json({ error: "Failed to process" }, { status: 500 });
    }
    return NextResponse.json({ received: true });
  }

  if (event.event !== "order.paid" && event.event !== "payment.captured") {
    // Other events are ignored on purpose.
    return NextResponse.json({ received: true });
  }
  const payment = event.payload?.payment?.entity;
  if (!payment?.id || !payment.order_id) return NextResponse.json({ received: true });
  // Orders made outside Lettr (e.g. a payment link) aren't ours to handle.
  if (!(await getPaymentRecord(payment.order_id))) return NextResponse.json({ received: true });

  try {
    await fulfilProPayment(payment.order_id, payment.id);
  } catch (err) {
    // 500 makes Razorpay retry, so a paid order never gets lost.
    Sentry.captureException(err, { extra: { razorpayEvent: event.event, orderId: payment.order_id } });
    return NextResponse.json({ error: "Failed to process" }, { status: 500 });
  }
  return NextResponse.json({ received: true });
}
