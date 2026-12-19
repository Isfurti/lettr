import { listSubscriptionsToStop, setSubscriptionStatus } from "@/lib/db";
import { ALREADY_STOPPED, liveRazorpayCalls, type RazorpayCalls } from "@/lib/account-deletion";

/**
 * Stops every halted renewing plan of this member at Razorpay before they start a new plan or buy a pass.
 *
 * A halted plan has stopped charging, but Razorpay emails the member a link to change the card on it, and doing that
 * switches it back on and charges it. Left alone, a member who has since bought something else could be charged twice.
 * Returns ok:false when Razorpay refuses and the plan is not already stopped there: the caller must not go ahead.
 */
export async function cancelHaltedPlans(
  userId: string,
  razorpay: RazorpayCalls = liveRazorpayCalls
): Promise<{ ok: true } | { ok: false; error: unknown }> {
  const { halted } = await listSubscriptionsToStop(userId);
  for (const sub of halted) {
    try {
      await razorpay.cancel(sub.id);
    } catch (error) {
      // Maybe it was already stopped at Razorpay and our copy missed the news.
      const state = await razorpay.status(sub.id).catch(() => null);
      if (!state || !ALREADY_STOPPED.has(state)) return { ok: false, error };
    }
    await setSubscriptionStatus(sub.id, "cancelled");
  }
  return { ok: true };
}
