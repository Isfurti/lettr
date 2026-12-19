import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { cronAuthorized } from "@/lib/cron-auth";
import { ALERT_SLICES, runAlertSlice } from "@/lib/job-alerts";
import { publicMessage } from "@/lib/public-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
/** Leaves room to finish the alert in progress and answer. */
const BUDGET_MS = 240_000;

/**
 * Job alert emails for one slice of the members: /api/cron/jobs-alerts/0 to /2 (vercel.json runs each once a day,
 * after the matching job). Only Vercel's scheduler (or a caller holding CRON_SECRET) may call this.
 * Add ?dryRun=1 to count what would be sent without sending or changing anything.
 */
export async function GET(req: Request, ctx: { params: Promise<{ slice: string }> }) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { slice: param } = await ctx.params;
  const slice = /^\d+$/.test(param) ? Number(param) : -1;
  if (slice < 0 || slice >= ALERT_SLICES) return NextResponse.json({ ok: false, error: `slice must be 0 to ${ALERT_SLICES - 1}` }, { status: 400 });
  const dryRun = new URL(req.url).searchParams.get("dryRun") === "1";
  try {
    const out = await runAlertSlice(slice, { budgetMs: BUDGET_MS, dryRun, onError: (e) => Sentry.captureException(e) });
    return NextResponse.json({ ok: true, dryRun, ...out });
  } catch (err) {
    Sentry.captureException(err);
    return NextResponse.json({ ok: false, error: publicMessage(err, "Failed") }, { status: 500 });
  }
}
