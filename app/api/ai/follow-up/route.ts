import { NextResponse } from "next/server";
import { z } from "zod";
import * as Sentry from "@sentry/nextjs";
import { auth } from "@/lib/auth";
import { buildFollowUpPrompt, draftFollowUp } from "@/lib/ai";
import { trackAiUsage } from "@/lib/ai-usage";
import { getApplication, getResume, getUserById } from "@/lib/db";
import {
  appliedDayLabel,
  cleanFollowUp,
  followUpSubject,
} from "@/lib/follow-up";
import { usageContext, usedSoFar } from "@/lib/free-usage";
import { canUseFollowUp } from "@/lib/limits";
import { marketOf } from "@/lib/market";
import { publicMessage } from "@/lib/public-error";
import { checkAndRecordRateLimit } from "@/lib/rate-limit";
import { parseStoredResume } from "@/lib/resume-version";

// Depends on who is signed in.
export const dynamic = "force-dynamic";

const Schema = z.object({ applicationId: z.string().min(1).max(100) });

/**
 * Premium: drafts a short follow-up email for one job in the Applied column.
 * Only the member's own application and linked resume are read. Nothing is sent
 * for them and the draft is not stored.
 */
export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const userId = (session.user as { id: string }).id;

  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });

  const user = await getUserById(userId);
  const ctx = await usageContext(
    user ?? { id: userId, email: session.user.email },
  );
  const allowance = canUseFollowUp(ctx.tier, await usedSoFar(ctx, "follow_up"));
  if (!allowance.allowed)
    return NextResponse.json(
      { error: allowance.reason, upgradeRequired: true },
      { status: 402 },
    );

  const app = await getApplication(userId, parsed.data.applicationId);
  if (!app)
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  if (app.status !== "applied")
    return NextResponse.json(
      { error: "Follow-up drafts are for jobs in Applied." },
      { status: 400 },
    );

  const rate = await checkAndRecordRateLimit(userId, "follow-up", 5, 10);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `Too many requests. Try again in ${rate.retryAfterSeconds}s.` },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSeconds) },
      },
    );
  }

  // The monthly count is recorded after a successful draft, so a few parallel requests can pass the last slot.
  // The burst limit above keeps that to a handful, which is fine for a fair-use limit.
  try {
    const stored = app.resume_id
      ? await getResume(app.resume_id, userId)
      : undefined;
    const resume = stored ? parseStoredResume(stored.data) : null;
    const prompt = buildFollowUpPrompt({
      candidateName: (resume?.contact.fullName || user?.name || "").trim(),
      role: app.role,
      company: app.company,
      appliedOn: appliedDayLabel(app.applied_on),
      resume,
      market: resume
        ? (marketOf(resume.customization) ?? undefined)
        : undefined,
    });
    const { value, model, usage } = await draftFollowUp(prompt);
    await trackAiUsage({ userId, feature: "follow_up", model, usage });
    const body = cleanFollowUp(value);
    if (body.length < 40)
      return NextResponse.json(
        { error: "Couldn't write a draft this time. Try again." },
        { status: 422 },
      );
    return NextResponse.json({
      subject: followUpSubject(app.role, app.company),
      body,
    });
  } catch (err) {
    Sentry.captureException(err);
    return NextResponse.json(
      { error: publicMessage(err, "AI generation failed") },
      { status: 502 },
    );
  }
}
