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
 * "Pay now" for a plan whose renewal failed and is still being retried (pending): the address of Razorpay's page where the member pays the due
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
    // Razorpay may already have collected it (a retry worked) before its event reached us: nothing to pay. If this
    // keeps happening for the same plan, its webhook is late or lost, so it is reported.
    if (live.status === "active") {
      Sentry.captureMessage("Pay now: Razorpay shows the plan active while Lettr still has it pending", {
        level: "warning",
        extra: { subscriptionId: sub.id },
      });
      return NextResponse.json({ ok: true, alreadyPaid: true });
    }
    // Only a pending plan is paid from here. On a halted plan Razorpay just saves a new card and reactivates it
    // without collecting the missed payment, so the member would "pay" and still have no Premium.
    if (live.status === "halted") {
      return NextResponse.json(
        { error: "Your plan stopped after the payment tries ran out. Please pick a plan again from the pricing page." },
        { status: 409 }
      );
    }
    if (live.status !== "pending") {
      return NextResponse.json({ error: "Your plan has ended at Razorpay. Please refresh in a minute, or pick a plan again from the pricing page." }, { status: 409 });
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
