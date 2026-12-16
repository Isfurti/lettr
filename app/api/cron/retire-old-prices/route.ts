import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { cronAuthorized } from "@/lib/cron-auth";
import { publicMessage } from "@/lib/public-error";
import { retireOldPrices } from "@/lib/old-prices";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Release-day run (not on a schedule): sets every renewing plan bought at an old price to end at its next renewal date
 * and emails the member. By default it only counts what it would do. To act, add `?run=1&confirm=<found>`, where found is the
 * number a dry run reported. Safe to run again. Run it before the 02:00 UTC billing job, and remove this route when the
 * old prices are removed from the code (a later price change would make it stop plans that are not old).
 *
 * Only someone holding CRON_SECRET can call this. If CRON_SECRET is not set, nobody can.
 */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const q = new URL(req.url).searchParams;
  const run = q.get("run") === "1";
  try {
    if (run) {
      // Acting needs two things: the Razorpay keys must match this environment (live keys only on production, test keys
      // anywhere else), and `confirm` must equal the number a dry run just reported, so a stale or mistyped call does nothing.
      const live = (process.env.RAZORPAY_KEY_ID ?? "").startsWith("rzp_live_");
      const production = process.env.VERCEL_ENV === "production";
      if (live !== production) return NextResponse.json({ ok: false, error: "The Razorpay keys do not match this environment." }, { status: 409 });
      const preview = await retireOldPrices({ dryRun: true });
      if (q.get("confirm") !== String(preview.found)) {
        return NextResponse.json({ ok: false, error: "Add confirm=<found> from a dry run to act.", found: preview.found }, { status: 409 });
      }
    }
    return NextResponse.json({ ok: true, ...(await retireOldPrices({ dryRun: !run })) });
  } catch (err) {
    Sentry.captureException(err);
    return NextResponse.json({ ok: false, error: publicMessage(err, "Failed") }, { status: 500 });
  }
}
