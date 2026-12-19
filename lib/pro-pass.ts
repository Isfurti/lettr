import type { PlanId, RegionPrices, SellablePlanId } from "./plans";

/**
 * Premium is sold as one-time passes: pay once for 1, 3 or 12 months, no
 * automatic renewal. Buying again while Premium is still running adds the new
 * months after the time that's left. Pure helpers only (no database), so
 * they can be unit tested.
 */
export const PRO_PASSES: Record<PlanId, { months: number; name: string }> = {
  monthly: { months: 1, name: "1-month pass" },
  quarter: { months: 3, name: "3-month pass" },
  yearly: { months: 12, name: "12-month pass" },
};

/** Any plan that can be stored, including the old yearly plan that existing members may still be on. */
export function isPlanId(value: unknown): value is PlanId {
  return value === "monthly" || value === "quarter" || value === "yearly";
}

/** A plan that can be bought today. The yearly plan is no longer sold, so a request for it is refused. */
export function isSellablePlan(value: unknown): value is SellablePlanId {
  return value === "monthly" || value === "quarter";
}

/** The pass price in the currency's smallest unit (paise, cents), as Razorpay expects. */
export function passAmountMinor(prices: RegionPrices, plan: SellablePlanId): number {
  return Math.round(prices[plan] * 100);
}

/** What the invoice and the Razorpay checkout call it, e.g. "Lettr Premium - 3-month pass". */
export function passDescription(plan: PlanId): string {
  return `Lettr Premium - ${PRO_PASSES[plan].name}`;
}

/** Premium that someone paid for has an end date; Premium given by the Lettr team doesn't. */
export function hasPaidPro(user: { plan: string; pro_until: string | Date | null }): boolean {
  return user.plan === "pro" && user.pro_until != null;
}

/** True when a paid Premium pass has run out and the person should be back on Free. */
export function proHasLapsed(user: { plan: string; pro_until: string | Date | null }, now: Date = new Date()): boolean {
  if (!hasPaidPro(user)) return false;
  return new Date(user.pro_until as string | Date).getTime() < now.getTime();
}

/** Days before the end of Premium that the "your Premium ends soon" email goes out. */
export const PRO_REMINDER_DAYS = 3;

/** e.g. "17 Jan 2027", in India time. */
export function formatProDate(date: string | Date): string {
  return new Date(date).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

/* ---------- Auto-renewing plans ---------- */

/**
 * Once Razorpay Subscriptions is switched on, every plan renews automatically
 * at the end of its period (1, 3 or 12 months) until cancelled. People who
 * bought a one-time pass before that keep it as it is.
 */

/** Days before a renewal that the "renews soon" email goes out. */
export const RENEWAL_REMINDER_DAYS = 3;

/** How often each plan renews, in words: "every month", "every 3 months", "every year". */
export const RENEWAL_PERIOD: Record<PlanId, string> = {
  monthly: "every month",
  quarter: "every 3 months",
  yearly: "every year",
};

/** What the invoice and Razorpay call a renewing plan, e.g. "Lettr Premium - 3 months, renews automatically". */
export function renewingDescription(plan: PlanId): string {
  const name = plan === "monthly" ? "monthly" : plan === "quarter" ? "3 months" : "yearly";
  return `Lettr Premium - ${name}, renews automatically`;
}

/** Razorpay plan settings for each Lettr plan. */
export function razorpayPeriod(plan: PlanId): { period: "monthly" | "yearly"; interval: number } {
  if (plan === "yearly") return { period: "yearly", interval: 1 };
  return { period: "monthly", interval: plan === "quarter" ? 3 : 1 };
}

/** The renewing price in minor units: the same as the plan's listed price. */
export function renewingAmountMinor(prices: RegionPrices, plan: SellablePlanId): number {
  return passAmountMinor(prices, plan);
}

/**
 * The last moment of the calendar day (India time) that `date` falls on. Premium ends on its end date, so a
 * renewal charge that arrives a few hours late does not drop anyone to Free in between.
 */
export function endOfIndiaDay(date: Date): Date {
  const IST_OFFSET_MS = 5.5 * 3_600_000;
  const DAY_MS = 86_400_000;
  const startOfDayIst = Math.floor((date.getTime() + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;
  return new Date(startOfDayIst + DAY_MS - 1);
}

/**
 * When Premium should end for a subscription whose paid period ends at `currentEnd` (unix seconds): the end of
 * that day in India time. There is no grace period: when a renewal fails, Razorpay retries on the next three
 * days, and if a retry works Premium comes back (see recordSubscriptionCharge).
 */
export function autoRenewProUntil(currentEnd: number | null, months = 1, now: Date = new Date()): Date {
  const base = currentEnd ? new Date(currentEnd * 1000) : addMonths(now, months);
  return endOfIndiaDay(base);
}

function addMonths(d: Date, months: number): Date {
  const out = new Date(d);
  out.setUTCMonth(out.getUTCMonth() + months);
  return out;
}

/** The Razorpay plan cache key, so each plan and price gets one Razorpay plan, e.g. "quarter_USD_4900". */
export function renewingPlanKey(plan: PlanId, currency: string, amountMinor: number): string {
  return `${plan}_${currency.toUpperCase()}_${amountMinor}`;
}
