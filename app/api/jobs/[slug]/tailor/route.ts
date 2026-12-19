import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { getUserById } from "@/lib/db";
import { limitTier } from "@/lib/limits";
import { checkAndRecordRateLimit } from "@/lib/rate-limit";
import { saveJobToTracker } from "@/lib/job-save";

// Depends on who is signed in, so it must never be prepared at build time.
export const dynamic = "force-dynamic";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const Body = z.object({ resumeId: z.string().min(1).max(100) }).strict();

/**
 * Points the member's tracker entry for this job at the tailored copy they just saved. If the job is not on
 * their tracker yet it is added, as Saved, the same way the Save button does.
 */
export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const session = await auth();
  const id = (session?.user as { id?: string } | undefined)?.id;
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { slug } = await ctx.params;
  if (slug.length > 160 || !SLUG.test(slug)) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });

  const limit = await checkAndRecordRateLimit(id, "job-tailor-link", 60, 10);
  if (!limit.allowed) return NextResponse.json({ error: "Too many changes. Try again in a minute." }, { status: 429 });
  const user = await getUserById(id);
  if (!user) return NextResponse.json({ error: "Account not found" }, { status: 404 });

  const out = await saveJobToTracker(id, limitTier(user), slug, new Date(), { linkResumeId: body.data.resumeId });
  if (out.status === "bad_resume") return NextResponse.json({ error: "Resume not found" }, { status: 404 });
  if (out.status === "closed") return NextResponse.json({ error: "This job is no longer listed." }, { status: 410 });
  if (out.status === "full") return NextResponse.json({ error: out.reason, upgradeRequired: out.upgradeRequired }, { status: out.upgradeRequired ? 402 : 400 });
  return NextResponse.json({ ok: true, applicationId: out.application.id });
}
