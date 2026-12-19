import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { cronAuthorized } from "@/lib/cron-auth";
import { runAlertSlice } from "@/lib/job-alerts";
import { publicMessage } from "@/lib/public-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
/** Leaves room to finish the alert in progress and answer. */
const BUDGET_MS = 240_000;

/**
 * Job alert emails for members outside India time: /api/cron/jobs-alerts/local runs every hour at :30 (vercel.json) and
 * emails the members for whom it is 10:30 in their own time zone, once a day. Members with no saved zone or an India
 * zone keep the three daily calls /api/cron/jobs-alerts/0 to /2. Only Vercel's scheduler (or a caller holding
 * CRON_SECRET) may call this. Add ?dryRun=1 to count what would be sent without sending or changing anything.
 */
export async function GET(req: Request) {
  if (!cronAuthorized(req))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const dryRun = new URL(req.url).searchParams.get("dryRun") === "1";
  try {
    const out = await runAlertSlice(0, {
      budgetMs: BUDGET_MS,
      dryRun,
      who: "local",
      onError: (e) => Sentry.captureException(e),
    });
    return NextResponse.json({ ok: true, dryRun, ...out });
  } catch (err) {
    Sentry.captureException(err);
    return NextResponse.json(
      { ok: false, error: publicMessage(err, "Failed") },
      { status: 500 },
    );
  }
}
