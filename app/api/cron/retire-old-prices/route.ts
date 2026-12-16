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
 * and emails the member. By default it only counts what it would do. Add `?run=1` to do it. Safe to run again.
 *
 * Only someone holding CRON_SECRET can call this. If CRON_SECRET is not set, nobody can.
 */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const run = new URL(req.url).searchParams.get("run") === "1";
  try {
    return NextResponse.json({ ok: true, ...(await retireOldPrices({ dryRun: !run })) });
  } catch (err) {
    Sentry.captureException(err);
    return NextResponse.json({ ok: false, error: publicMessage(err, "Failed") }, { status: 500 });
  }
}
