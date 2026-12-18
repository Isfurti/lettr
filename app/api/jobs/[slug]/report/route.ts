import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { isReportReason } from "@/lib/job-report-reasons";
import { reportJob } from "@/lib/job-reports";
import { checkAndRecordRateLimit } from "@/lib/rate-limit";

// Depends on who is signed in, so it must never be prepared at build time.
export const dynamic = "force-dynamic";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A signed-in member reports a job with one reason. Members only: a report names no one to the employer, but it must not be free to spam. */
export async function POST(
  req: Request,
  ctx: { params: Promise<{ slug: string }> },
) {
  const session = await auth();
  const id = (session?.user as { id?: string } | undefined)?.id;
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { slug } = await ctx.params;
  if (slug.length > 160 || !SLUG.test(slug))
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  const body = (await req.json().catch(() => null)) as {
    reason?: unknown;
  } | null;
  if (!isReportReason(body?.reason))
    return NextResponse.json({ error: "Pick a reason." }, { status: 400 });
  const limit = await checkAndRecordRateLimit(id, "job-report", 10, 60);
  if (!limit.allowed)
    return NextResponse.json(
      { error: "Too many reports. Try again later." },
      { status: 429 },
    );
  const result = await reportJob(id, slug, body.reason);
  if (result === "missing")
    return NextResponse.json(
      { error: "This job could not be found." },
      { status: 404 },
    );
  return NextResponse.json({ ok: true });
}
