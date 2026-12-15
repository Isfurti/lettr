import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { dismissSuggested } from "@/lib/matching";
import { checkAndRecordRateLimit } from "@/lib/rate-limit";

// Depends on who is signed in, so it must never be prepared at build time.
export const dynamic = "force-dynamic";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Dismisses a Suggested job for good: it is never suggested to this member again. */
export async function POST(_req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const session = await auth();
  const id = (session?.user as { id?: string } | undefined)?.id;
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { slug } = await ctx.params;
  if (slug.length > 160 || !SLUG.test(slug)) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  const limit = await checkAndRecordRateLimit(id, "job-dismiss", 60, 10);
  if (!limit.allowed) return NextResponse.json({ error: "Too many changes. Try again in a minute." }, { status: 429 });
  if (!(await dismissSuggested(id, slug))) return NextResponse.json({ error: "This job is not in your suggestions." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
