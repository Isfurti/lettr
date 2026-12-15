import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { cronAuthorized } from "@/lib/cron-auth";
import { MATCH_SLICES, runMatchSlice } from "@/lib/matching";
import { publicMessage } from "@/lib/public-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
/** Leaves room to finish the member in progress and answer. */
const BUDGET_MS = 240_000;

/**
 * Daily Suggested jobs for one slice of the members: /api/cron/jobs-match/0 to /2 (vercel.json runs each once a
 * day, after the last feed slice). Only Vercel's scheduler (or a caller holding CRON_SECRET) may call this.
 */
export async function GET(req: Request, ctx: { params: Promise<{ slice: string }> }) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { slice: param } = await ctx.params;
  const slice = /^\d+$/.test(param) ? Number(param) : -1;
  if (slice < 0 || slice >= MATCH_SLICES) return NextResponse.json({ ok: false, error: `slice must be 0 to ${MATCH_SLICES - 1}` }, { status: 400 });
  try {
    const out = await runMatchSlice(slice, { budgetMs: BUDGET_MS, onError: (e) => Sentry.captureException(e) });
    return NextResponse.json({ ok: true, ...out });
  } catch (err) {
    Sentry.captureException(err);
    return NextResponse.json({ ok: false, error: publicMessage(err, "Failed") }, { status: 500 });
  }
}
