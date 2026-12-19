import * as Sentry from "@sentry/nextjs";
import pool, { claimBillingEvent, ensureSchema, releaseBillingEvent, setSubscriptionStatus, type ProSubscriptionRow } from "@/lib/db";
import { ALREADY_STOPPED } from "@/lib/account-deletion";
import { sendOldPlanEndingEmail } from "@/lib/email";
import { cancelSubscriptionAtCycleEnd, cancelSubscriptionNow, fetchSubscription } from "@/lib/razorpay";
import { formatProDate, passAmountMinor } from "@/lib/pro-pass";
import { getRegionPrices, REGION_PRICES, SELLABLE_PLANS } from "@/lib/plans";
import { formatMinor } from "@/lib/pro-payments";

/**
 * Retiring the old prices (spec, section 7, point 3). On release day every renewing plan bought at an old price is set to
 * end at its next renewal date, and the member is emailed to renew at the new price. Nobody is charged a higher amount
 * they never agreed to, and nothing renews at an old price.
 *
 * An old plan is a yearly plan (not sold any more), or a monthly / 3-month plan whose stored amount is not one of the
 * prices on sale in its currency. Their plan ids stay known to the payment handler (nothing here removes them), so a
 * charge Razorpay still sends for one is recorded as before; deleting the old plan ids is a dated follow-up.
 */

/** Every price now on sale for a plan, in minor units, in one currency (the three USD regions have three prices). */
export function currentAmounts(plan: string, currency: string): Set<number> {
  const out = new Set<number>();
  if (!(SELLABLE_PLANS as readonly string[]).includes(plan)) return out;
  for (const p of Object.values(REGION_PRICES)) {
    if (p.currency === currency.toUpperCase()) out.add(passAmountMinor(p, plan as "monthly" | "quarter"));
  }
  return out;
}

export function isOldPriceSubscription(sub: { plan_id: string; amount: number; currency: string }): boolean {
  return !currentAmounts(sub.plan_id, sub.currency).has(Number(sub.amount));
}

/** The calls to Razorpay and the mailbox, replaceable so tests can stand in for them. */
export type RetireDeps = {
  cancelAtCycleEnd: (id: string) => Promise<unknown>;
  cancelNow: (id: string) => Promise<unknown>;
  status: (id: string) => Promise<string>;
  sendEmail: typeof sendOldPlanEndingEmail;
};
export const liveRetireDeps: RetireDeps = {
  cancelAtCycleEnd: cancelSubscriptionAtCycleEnd,
  cancelNow: cancelSubscriptionNow,
  status: async (id) => (await fetchSubscription(id)).status,
  sendEmail: sendOldPlanEndingEmail,
};

export type RetireResult = {
  dryRun: boolean;
  /** Old-price plans that still charge and were not yet set to stop. */
  found: number;
  /** Set to end at the next renewal date (active plans). */
  markedAtCycleEnd: number;
  /** Stopped now: a plan whose renewal had failed and was being retried (the time already paid for is not affected). */
  stoppedNow: number;
  /** Razorpay had already stopped them; our copy is corrected and nobody is emailed. */
  alreadyStopped: number;
  /** Emails waiting to go (dry run) or sent. */
  emailsWaiting: number;
  emailsSent: number;
  /** Plans or emails that failed this time: run again to retry only those. */
  failed: number;
  /** Which old prices were found, as "plan currency amount" (the amount in whole currency units): count. */
  byPrice: Record<string, number>;
  /** Halted old-price plans cancelled now (counted, not cancelled, in a dry run). Their members get no email: they have nothing running. */
  halted: number;
  /** Old-price plans this run deliberately does not touch, by reason: unpaid checkout (created), no member (account deleted, plan left running by choice). */
  notTouched: { created: number; noMember: number };
  /** Plans that failed this time, so they can be looked at. Subscription ids only. */
  failedIds: string[];
  stoppedEarly: boolean;
};

const MARKED = "old-price-marked:";
const NOTICED = "old-price-notice:";
const RUN_BUDGET_MS = 80_000;

type LiveRow = ProSubscriptionRow & { email: string };

async function liveOldSubscriptions(userIds: string[] | null): Promise<LiveRow[]> {
  const r = await pool.query<LiveRow>(
    `SELECT s.*, u.email FROM pro_subscriptions s JOIN users u ON u.id = s.user_id
      WHERE s.status IN ('active', 'pending') AND NOT s.cancel_at_cycle_end
        AND ($1::text[] IS NULL OR s.user_id = ANY($1))
      ORDER BY s.created_at, s.id`,
    [userIds]
  );
  return r.rows.filter(isOldPriceSubscription);
}

/**
 * Halted old-price plans (failed renewals, no longer charging). Razorpay emails the member a card-change link that switches
 * a halted plan back on, which would charge it at the old price, so these are cancelled now.
 */
async function haltedOldSubscriptions(userIds: string[] | null): Promise<ProSubscriptionRow[]> {
  const r = await pool.query<ProSubscriptionRow>(
    `SELECT s.* FROM pro_subscriptions s
      WHERE s.status = 'halted' AND ($1::text[] IS NULL OR s.user_id = ANY($1))
      ORDER BY s.created_at, s.id`,
    [userIds]
  );
  return r.rows.filter(isOldPriceSubscription);
}

/** Old-price plans this run leaves alone, counted so the dry run shows them. */
async function untouchedOldSubscriptions(userIds: string[] | null): Promise<RetireResult["notTouched"]> {
  const r = await pool.query<ProSubscriptionRow>(
    `SELECT s.* FROM pro_subscriptions s
      WHERE (s.status = 'created' OR (s.user_id IS NULL AND s.status IN ('active', 'pending') AND NOT s.cancel_at_cycle_end))
        AND ($1::text[] IS NULL OR s.user_id = ANY($1))`,
    [userIds]
  );
  const out = { created: 0, noMember: 0 };
  for (const s of r.rows.filter(isOldPriceSubscription)) {
    if (s.user_id === null) out.noMember++;
    else out.created++;
  }
  return out;
}

/**
 * Writes "this plan is stopped" and "this member is waiting for the notice" together, so a plan can never be stopped
 * here without its notice being remembered (a stopped plan is skipped by the next run, so the notice would be lost).
 */
async function recordStopped(id: string, how: "cycle_end" | "now"): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (how === "now") await client.query("UPDATE pro_subscriptions SET status = 'cancelled', updated_at = now() WHERE id = $1", [id]);
    else await client.query("UPDATE pro_subscriptions SET cancel_at_cycle_end = true, updated_at = now() WHERE id = $1", [id]);
    await client.query("INSERT INTO billing_events (event_id, kind, payment_id) VALUES ($1, 'old_price_marked', NULL) ON CONFLICT (event_id) DO NOTHING", [MARKED + id]);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

type NoticeRow = ProSubscriptionRow & { email: string; country_code: string | null; pricing_tier: string | null; plan: string; pro_until: string | Date | null };

/** Plans this run (or an earlier one) marked, whose member has not yet been emailed. */
async function waitingNotices(userIds: string[] | null): Promise<NoticeRow[]> {
  const r = await pool.query<NoticeRow>(
    `SELECT s.*, u.email, u.country_code, u.pricing_tier, u.plan, u.pro_until
       FROM billing_events m
       JOIN pro_subscriptions s ON s.id = substr(m.event_id, $1)
       JOIN users u ON u.id = s.user_id
      WHERE m.kind = 'old_price_marked'
        AND NOT EXISTS (SELECT 1 FROM billing_events n WHERE n.event_id = $2 || s.id)
        AND ($3::text[] IS NULL OR s.user_id = ANY($3))
      ORDER BY m.received_at, s.id`,
    [MARKED.length + 1, NOTICED, userIds]
  );
  return r.rows;
}

function noticeFor(row: NoticeRow, now: Date) {
  const prices = getRegionPrices(row.country_code, row.pricing_tier);
  const running = row.plan === "pro" && row.pro_until != null && new Date(row.pro_until).getTime() >= now.getTime();
  return {
    email: row.email,
    premiumUntil: running && row.pro_until ? formatProDate(row.pro_until) : null,
    monthly: formatMinor(passAmountMinor(prices, "monthly"), prices.currency),
    quarter: formatMinor(passAmountMinor(prices, "quarter"), prices.currency),
    taxNote: prices.taxNote ?? null,
  };
}

/**
 * Sets every live old-price plan to stop at its next renewal date and emails the member. Safe to run again: a plan that
 * was marked is never marked twice, and a member is never emailed twice (the notice is claimed first, and given back if the
 * email fails, so the next run tries only that member again). A plan the member already set to stop is left alone and
 * gets no email. With `dryRun` it only counts.
 */
export async function retireOldPrices(opts: { dryRun?: boolean; now?: Date; deps?: RetireDeps; clock?: () => number; userIds?: string[] } = {}): Promise<RetireResult> {
  await ensureSchema();
  const dryRun = opts.dryRun ?? true;
  const deps = opts.deps ?? liveRetireDeps;
  const now = opts.now ?? new Date();
  const clock = opts.clock ?? Date.now;
  const start = clock();
  const userIds = opts.userIds ?? null;
  const over = () => clock() - start >= RUN_BUDGET_MS;
  const out: RetireResult = { dryRun, found: 0, markedAtCycleEnd: 0, stoppedNow: 0, alreadyStopped: 0, emailsWaiting: 0, emailsSent: 0, failed: 0, byPrice: {}, halted: 0, notTouched: { created: 0, noMember: 0 }, failedIds: [], stoppedEarly: false };

  const live = await liveOldSubscriptions(userIds);
  out.found = live.length;
  out.notTouched = await untouchedOldSubscriptions(userIds);
  const haltedPlans = await haltedOldSubscriptions(userIds);
  if (dryRun) out.halted = haltedPlans.length;
  for (const s of live) {
    const k = `${s.plan_id} ${s.currency} ${Number(s.amount) / 100}`;
    out.byPrice[k] = (out.byPrice[k] ?? 0) + 1;
  }

  if (!dryRun) {
    for (const s of live) {
      if (over()) {
        out.stoppedEarly = true;
        break;
      }
      try {
        if (s.status === "pending") {
          // A renewal failed and Razorpay is still retrying it. "At the end of the cycle" would leave the unpaid cycle open
          // for more retries at the old price, so it is stopped now. Premium already paid for runs to its end date either way.
          const state = await stopAtRazorpay(deps, s.id, () => deps.cancelNow(s.id));
          if (state === "already") {
            await setSubscriptionStatus(s.id, "cancelled");
            out.alreadyStopped++;
            continue; // Razorpay stopped it before we got here: no email
          }
          await recordStopped(s.id, "now");
          out.stoppedNow++;
        } else {
          const state = await stopAtRazorpay(deps, s.id, () => deps.cancelAtCycleEnd(s.id));
          if (state === "already") {
            await setSubscriptionStatus(s.id, "cancelled");
            out.alreadyStopped++;
            continue; // nothing left to renew, so no email
          }
          await recordStopped(s.id, "cycle_end");
          out.markedAtCycleEnd++;
        }
      } catch (err) {
        out.failed++;
        out.failedIds.push(s.id);
        Sentry.captureException(err, { extra: { subscriptionId: s.id } });
      }
    }
  }

  if (!dryRun) {
    for (const s of haltedPlans) {
      if (over()) {
        out.stoppedEarly = true;
        break;
      }
      try {
        await stopAtRazorpay(deps, s.id, () => deps.cancelNow(s.id)); // "already stopped" at Razorpay counts as done
        await setSubscriptionStatus(s.id, "cancelled");
        out.halted++;
      } catch (err) {
        out.failed++;
        out.failedIds.push(s.id);
        Sentry.captureException(err, { extra: { subscriptionId: s.id } });
      }
    }
  }

  const waiting = await waitingNotices(userIds);
  if (dryRun) {
    out.emailsWaiting = waiting.length + live.length; // at most: a plan Razorpay turns out to have stopped already gets none
    return out;
  }
  for (const row of waiting) {
    if (over()) {
      out.stoppedEarly = true;
      break;
    }
    const claimed = await claimBillingEvent({ eventId: NOTICED + row.id, kind: "old_price_notice", paymentId: null });
    if (!claimed) continue;
    try {
      const r = row.email ? await deps.sendEmail(noticeFor(row, now)) : { sent: true };
      if (!r.sent) throw new Error(r.reason ?? "email not sent");
      out.emailsSent++;
    } catch (err) {
      await releaseBillingEvent(NOTICED + row.id).catch(() => {});
      out.failed++;
      out.failedIds.push(row.id);
      Sentry.captureException(err, { extra: { subscriptionId: row.id } });
    }
  }
  return out;
}

/**
 * Runs one Razorpay stop. If Razorpay refuses, checks whether the plan is already stopped there (its own retries can run
 * out before our copy hears): then it counts as stopped. Anything else throws.
 */
async function stopAtRazorpay(deps: RetireDeps, id: string, stop: () => Promise<unknown>): Promise<"stopped" | "already"> {
  try {
    await stop();
    return "stopped";
  } catch (err) {
    const state = await deps.status(id).catch(() => null);
    if (state && ALREADY_STOPPED.has(state)) return "already";
    throw err;
  }
}
