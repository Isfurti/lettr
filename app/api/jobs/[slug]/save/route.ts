import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getUserById } from "@/lib/db";
import { limitTier } from "@/lib/limits";
import { checkAndRecordRateLimit } from "@/lib/rate-limit";
import { isJobSaved, saveJobToTracker } from "@/lib/job-save";

// Depends on who is signed in, so it must never be prepared at build time.
export const dynamic = "force-dynamic";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

async function userId() {
  const session = await auth();
  return (session?.user as { id?: string } | undefined)?.id ?? null;
}

type Ctx = { params: Promise<{ slug: string }> };

/** Whether the signed-in member already has this job on their tracker. */
export async function GET(_req: Request, ctx: Ctx) {
  const id = await userId();
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { slug } = await ctx.params;
  if (slug.length > 160 || !SLUG.test(slug)) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  return NextResponse.json({ saved: await isJobSaved(id, slug) });
}

/** Saves the job to the tracker as Saved, with a copy of its details. Saving it again changes nothing. */
export async function POST(_req: Request, ctx: Ctx) {
  const id = await userId();
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { slug } = await ctx.params;
  if (slug.length > 160 || !SLUG.test(slug)) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  const limit = await checkAndRecordRateLimit(id, "job-save", 60, 10);
  if (!limit.allowed) return NextResponse.json({ error: "Too many changes. Try again in a minute." }, { status: 429 });

  const user = await getUserById(id);
  if (!user) return NextResponse.json({ error: "Account not found" }, { status: 404 });

  const out = await saveJobToTracker(id, limitTier(user), slug);
  if (out.status === "bad_resume") return NextResponse.json({ error: "Resume not found" }, { status: 404 });
  if (out.status === "closed") return NextResponse.json({ error: "This job is no longer listed, so it can't be saved." }, { status: 410 });
  if (out.status === "full") {
    return NextResponse.json({ error: out.reason, upgradeRequired: out.upgradeRequired }, { status: out.upgradeRequired ? 402 : 400 });
  }
  return NextResponse.json({ ok: true, already: out.status === "already", applicationId: out.application.id }, { status: out.status === "saved" ? 201 : 200 });
}
