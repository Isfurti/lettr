import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { cronAuthorized } from "@/lib/cron-auth";
import { expireOldJobs } from "@/lib/jobs-db";
import { BOARDS } from "@/lib/jobs/boards";
import { makeJsonGetter } from "@/lib/jobs/http";
import { boardsForSlice, INGEST_SLICES, runSlice } from "@/lib/jobs/run-slice";
import { sourceKey } from "@/lib/jobs/sources";
import { publicMessage } from "@/lib/public-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// One call has a time limit (300 s on every plan, more on Premium), so the companies are split into slices.
export const maxDuration = 300;
/** Leaves room to finish the board in progress, expire old jobs and answer. */
const BUDGET_MS = 230_000;
/** No request may run past this, so the function is never cut off in the middle of a save. */
const HARD_STOP_MS = 270_000;

/**
 * Job feed ingestion for one slice of the companies: /api/cron/jobs-ingest/0 to /5 (vercel.json runs each once
 * a day; each slice has its own path because a query string in a cron path is not a documented feature).
 * /api/cron/jobs-ingest/board?source=greenhouse:acme runs a single board, for checking a new one by hand.
 * Only Vercel's scheduler (or a caller holding CRON_SECRET) may call this.
 */
export async function GET(req: Request, ctx: { params: Promise<{ slice: string }> }) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { slice: sliceParam } = await ctx.params;
  try {
    let boards;
    if (sliceParam === "board") {
      const only = new URL(req.url).searchParams.get("source");
      boards = BOARDS.filter((b) => sourceKey(b) === only);
      if (!boards.length) return NextResponse.json({ ok: false, error: "No such board" }, { status: 404 });
    } else {
      const slice = /^\d+$/.test(sliceParam) ? Number(sliceParam) : -1;
      if (slice < 0 || slice >= INGEST_SLICES) {
        return NextResponse.json({ ok: false, error: `slice must be 0 to ${INGEST_SLICES - 1}` }, { status: 400 });
      }
      boards = boardsForSlice(BOARDS, slice);
    }
    // Expiry first: it is cheap and must happen even if the boards use all the time.
    const expired = await expireOldJobs(new Date());
    const { results, skipped, elapsedMs } = await runSlice({
      boards,
      get: makeJsonGetter({ deadline: Date.now() + HARD_STOP_MS }),
      budgetMs: BUDGET_MS,
    });
    const failed = results.filter((r) => r.error && !r.error.startsWith("removal skipped")).length;
    return NextResponse.json({
      ok: true,
      boards: results.length,
      failed,
      skipped,
      expired,
      elapsedMs,
      fetched: results.reduce((n, r) => n + r.fetched, 0),
      inserted: results.reduce((n, r) => n + r.inserted, 0),
      updated: results.reduce((n, r) => n + r.updated, 0),
      removed: results.reduce((n, r) => n + r.removed, 0),
    });
  } catch (err) {
    Sentry.captureException(err);
    return NextResponse.json({ ok: false, error: publicMessage(err, "Failed") }, { status: 500 });
  }
}
