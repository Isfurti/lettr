import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hideJob } from "@/lib/matching";
import { checkAndRecordRateLimit } from "@/lib/rate-limit";

// Depends on who is signed in, so it must never be prepared at build time.
export const dynamic = "force-dynamic";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Hides a job for good: it is left out of this member's feeds and never suggested again. */
export async function POST(_req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const session = await auth();
  const id = (session?.user as { id?: string } | undefined)?.id;
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { slug } = await ctx.params;
  if (slug.length > 160 || !SLUG.test(slug)) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  const limit = await checkAndRecordRateLimit(id, "job-dismiss", 60, 10);
  if (!limit.allowed) return NextResponse.json({ error: "Too many changes. Try again in a minute." }, { status: 429 });
  const result = await hideJob(id, slug);
  if (result === "saved") return NextResponse.json({ error: "You saved this job, so it stays. Remove it from your tracker first." }, { status: 409 });
  if (result === "missing") return NextResponse.json({ error: "This job could not be hidden." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
