import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { auth } from "@/lib/auth";
import { getActiveSubscriptionForUser, getUserById, markSubscriptionCancelling, setSubscriptionStatus } from "@/lib/db";
import { cancelSubscriptionAtCycleEnd, cancelSubscriptionNow, fetchSubscription } from "@/lib/razorpay";
import { ALREADY_STOPPED } from "@/lib/account-deletion";
import { sendAutoRenewCancelledEmail } from "@/lib/email";
import { formatProDate } from "@/lib/pro-pass";

/** Stops auto-renew. Premium keeps running until the end of the period already paid for. */
export async function POST() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const userId = (session.user as { id: string }).id;

  const sub = await getActiveSubscriptionForUser(userId);
  if (!sub) return NextResponse.json({ error: "You don't have a renewing Premium plan." }, { status: 404 });
  if (sub.cancel_at_cycle_end) return NextResponse.json({ ok: true });

  try {
    if (sub.status === "pending") {
      // A renewal failed and Razorpay is still retrying it. "At the end of the cycle" would leave the unpaid cycle open
      // for more retries, which could charge after the member cancelled, so a pending plan is cancelled now. Premium is
      // not affected: the time already paid for runs to its end date either way.
      try {
        await cancelSubscriptionNow(sub.id);
      } catch (err) {
        // Razorpay may have stopped it already (the retries ran out) before its webhook reached us.
        const state = await fetchSubscription(sub.id).then((s) => s.status).catch(() => null);
        if (!state || !ALREADY_STOPPED.has(state)) throw err;
      }
      await setSubscriptionStatus(sub.id, "cancelled");
    } else {
      await cancelSubscriptionAtCycleEnd(sub.id);
      await markSubscriptionCancelling(sub.id);
    }
  } catch (err) {
    Sentry.captureException(err, { extra: { subscriptionId: sub.id } });
    return NextResponse.json(
      { error: "We couldn't cancel right now. Please try again, or email support and we'll do it for you." },
      { status: 502 }
    );
  }

  const user = await getUserById(userId);
  // Premium may already have run out while Razorpay was retrying (a pending plan): then the member is on Free.
  const premiumRunning = user?.plan === "pro" && Boolean(user.pro_until);
  if (user?.email) {
    await sendAutoRenewCancelledEmail({
      email: user.email,
      proUntil: premiumRunning && user.pro_until ? formatProDate(user.pro_until) : null,
    }).catch((err) => Sentry.captureException(err));
  }
  return NextResponse.json({ ok: true, proUntil: premiumRunning && user?.pro_until ? formatProDate(user.pro_until) : null });
}
