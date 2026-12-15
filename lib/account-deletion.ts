import { getActiveSubscriptionForUser, deleteUserAccount } from "@/lib/db";
import { cancelSubscriptionAtCycleEnd } from "@/lib/razorpay";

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
  | { status: "choice_needed" }
  /** Razorpay refused the cancel. Nothing was deleted, so no charge can be left running by accident. */
  | { status: "cancel_failed"; error: unknown };

/**
 * Deletes an account, asking first about a live subscription (spec, section 8).
 *
 * "Live" means active and not already set to stop: a plan set to end at its cycle end will not charge again,
 * so there is nothing left to ask about. The cancel runs BEFORE the delete: if it fails the account stays,
 * because deleting first would leave a plan charging for an account that no longer exists.
 * `cancel` is a parameter only so tests can stand in for Razorpay.
 */
export async function deleteAccountAskingAboutSubscription(
  userId: string,
  endSubscription: boolean | undefined,
  cancel: (subscriptionId: string) => Promise<unknown> = cancelSubscriptionAtCycleEnd
): Promise<DeletionResult> {
  const sub = await getActiveSubscriptionForUser(userId);
  const charging = !!sub && !sub.cancel_at_cycle_end;

  if (!charging) {
    await deleteUserAccount(userId);
    return { status: "deleted", subscription: "none" };
  }
  if (endSubscription === undefined) return { status: "choice_needed" };
  if (endSubscription === false) {
    await deleteUserAccount(userId);
    return { status: "deleted", subscription: "left_running" };
  }
  try {
    await cancel(sub.id);
  } catch (error) {
    return { status: "cancel_failed", error };
  }
  await deleteUserAccount(userId);
  return { status: "deleted", subscription: "ended" };
}
