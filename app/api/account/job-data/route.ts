import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { checkAndRecordRateLimit } from "@/lib/rate-limit";
import { deleteAllJobData, exportJobData, setSuggestedJobsOn } from "@/lib/job-data";
import { todayInIndia } from "@/lib/age";

// Depends on who is signed in, so it must never be prepared at build time.
export const dynamic = "force-dynamic";

async function userId() {
  const session = await auth();
  return (session?.user as { id?: string } | undefined)?.id ?? null;
}

/** Download my job data: one JSON file with the same data the jobs feature holds about the member. */
export async function GET() {
  const id = await userId();
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limit = await checkAndRecordRateLimit(id, "job-data-export", 10, 60);
  if (!limit.allowed) return NextResponse.json({ error: "Too many downloads. Try again later." }, { status: 429 });
  const data = await exportJobData(id);
  if (!data) return NextResponse.json({ error: "Account not found" }, { status: 404 });
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="lettr-job-data-${todayInIndia()}.json"`,
      "Cache-Control": "no-store",
    },
  });
}

/** Delete all my job data. Needs {"confirm": true} in the body, so a stray request cannot do it. */
export async function DELETE(req: Request) {
  const id = await userId();
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { confirm?: unknown } | null;
  if (body?.confirm !== true) return NextResponse.json({ error: "Confirmation needed." }, { status: 400 });
  const limit = await checkAndRecordRateLimit(id, "job-data-delete", 10, 60);
  if (!limit.allowed) return NextResponse.json({ error: "Too many tries. Try again later." }, { status: 429 });
  const deleted = await deleteAllJobData(id);
  if (!deleted) return NextResponse.json({ error: "Account not found" }, { status: 404 });
  return NextResponse.json({ ok: true, deleted });
}

/** Turn Suggested jobs back on after deleting job data. Body: {"suggested": true}. */
export async function PUT(req: Request) {
  const id = await userId();
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limit = await checkAndRecordRateLimit(id, "job-data-suggested", 20, 60);
  if (!limit.allowed) return NextResponse.json({ error: "Too many tries. Try again later." }, { status: 429 });
  const body = (await req.json().catch(() => null)) as { suggested?: unknown } | null;
  if (body?.suggested !== true) return NextResponse.json({ error: "Only turning Suggested jobs on is supported." }, { status: 400 });
  if (!(await setSuggestedJobsOn(id))) return NextResponse.json({ error: "Account not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
