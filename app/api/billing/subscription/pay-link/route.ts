import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { auth } from "@/lib/auth";
import { getActiveSubscriptionForUser } from "@/lib/db";
import { fetchSubscription } from "@/lib/razorpay";

/** Only Razorpay's own pages are ever opened from here, whatever the API returns. */
export function isRazorpayPayUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && (u.hostname === "rzp.io" || u.hostname === "razorpay.com" || u.hostname.endsWith(".razorpay.com"));
  } catch {
    return false;
  }
}

/**
 * "Pay now" for a plan whose renewal failed (pending): the address of Razorpay's page where the member pays the due
 * amount or changes the card, so they do not depend on finding Razorpay's email. When the payment goes through,
 * Razorpay sends the usual "charged" event and Premium comes back (see lib/billing-events.ts).
 */
export async function POST() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const userId = (session.user as { id: string }).id;

  const sub = await getActiveSubscriptionForUser(userId);
  if (!sub || sub.status !== "pending") {
    return NextResponse.json({ error: "There's no payment waiting on your plan." }, { status: 404 });
  }

  try {
    const live = await fetchSubscription(sub.id);
    // Razorpay may already have collected it (a retry worked) before its event reached us: nothing to pay.
    if (live.status === "active") return NextResponse.json({ ok: true, alreadyPaid: true });
    if (live.status !== "pending" && live.status !== "halted") {
      return NextResponse.json({ error: "Your plan can't take a payment right now. Please contact support." }, { status: 409 });
    }
    if (!isRazorpayPayUrl(live.short_url)) throw new Error("Razorpay returned no usable payment page");
    return NextResponse.json({ ok: true, url: live.short_url });
  } catch (err) {
    Sentry.captureException(err, { extra: { subscriptionId: sub.id } });
    return NextResponse.json(
      { error: "We couldn't open the payment page. Use the link in Razorpay's email, or try again in a moment." },
      { status: 502 }
    );
  }
}
