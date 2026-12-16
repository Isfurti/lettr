import { deleteUserAccount, listSubscriptionsToStop, setSubscriptionStatus } from "@/lib/db";
import { cancelSubscriptionNow, fetchSubscription } from "@/lib/razorpay";

/**
 * What happened to the member's auto-renewing Premium plan when the account was deleted.
 *  none          there was no plan that still charges
 *  ended         the member said yes: cancelled at Razorpay first, no refund of the period already paid
 *  left_running  the member said no: the plan keeps charging until they cancel it with the bank or Razorpay
 */
export type SubscriptionOutcome = "none" | "ended" | "left_running";

export type DeletionResult =
  | { status: "deleted"; subscription: SubscriptionOutcome }
  /** The member has a plan that still charges and has not answered yet: ask "End your subscription too?" */
  | { status: "choice_needed"; subscriptionIds: string[] }
  /** Razorpay refused the cancel. Nothing was deleted, so no charge can be left running by accident. */
  | { status: "cancel_failed"; error: unknown };

/** The Razorpay calls, replaceable so tests can stand in for Razorpay. */
export type RazorpayCalls = {
  cancel: (subscriptionId: string) => Promise<unknown>;
  status: (subscriptionId: string) => Promise<string>;
};
export const liveRazorpayCalls: RazorpayCalls = {
  cancel: (id) => cancelSubscriptionNow(id),
  status: async (id) => (await fetchSubscription(id)).status,
};
// A plan Razorpay already stopped: cancelling it again is refused, but there is nothing left to charge.
export const ALREADY_STOPPED = new Set(["cancelled", "completed", "expired"]);

/**
 * Deletes an account, asking first about a live subscription (spec, section 8).
 *
 * "Live" means active and not already set to stop: a plan set to end at its cycle end will not charge again,
 * so there is nothing left to ask about. The cancel runs BEFORE the delete: if it fails the account stays,
 * because deleting first would leave a plan charging for an account that no longer exists. Each plan that is
 * cancelled is also marked cancelled here at once, so a retry after a failed delete does not ask or cancel again.
 * A checkout started but never paid is cancelled too (best effort, whatever the member answered). So is a halted
 * plan, which the member could switch back on with the card-change link Razorpay emails: that cancel must work,
 * or nothing is deleted.
 */
export async function deleteAccountAskingAboutSubscription(
  userId: string,
  endSubscription: boolean | undefined,
  razorpay: RazorpayCalls = liveRazorpayCalls
): Promise<DeletionResult> {
  const { charging, unpaid, halted } = await listSubscriptionsToStop(userId);

  if (charging.length > 0 && endSubscription === undefined) {
    return { status: "choice_needed", subscriptionIds: charging.map((s) => s.id) };
  }

  if (charging.length > 0 && endSubscription === true) {
    for (const sub of charging) {
      try {
        await razorpay.cancel(sub.id);
      } catch (error) {
        // Maybe it was already stopped at Razorpay and our copy missed the news.
        const state = await razorpay.status(sub.id).catch(() => null);
        if (!state || !ALREADY_STOPPED.has(state)) return { status: "cancel_failed", error };
      }
      await setSubscriptionStatus(sub.id, "cancelled");
    }
  }

  // An unpaid checkout does not charge now but could switch on later (a payment finished on an old checkout page),
  // so it is stopped too, best effort.
  for (const sub of unpaid) {
    await razorpay.cancel(sub.id).catch(() => undefined);
    await setSubscriptionStatus(sub.id, "cancelled");
  }
  // A halted plan can be switched back on by the member, so a cancel that did not work must stop the deletion
  // (a charge for an account that is gone could not be explained or refunded by anyone).
  for (const sub of halted) {
    try {
      await razorpay.cancel(sub.id);
    } catch (error) {
      const state = await razorpay.status(sub.id).catch(() => null);
      if (!state || !ALREADY_STOPPED.has(state)) return { status: "cancel_failed", error };
    }
    await setSubscriptionStatus(sub.id, "cancelled");
  }

  await deleteUserAccount(userId);
  if (charging.length === 0) return { status: "deleted", subscription: "none" };
  return { status: "deleted", subscription: endSubscription ? "ended" : "left_running" };
}
