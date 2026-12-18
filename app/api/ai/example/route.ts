import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { auth } from "@/lib/auth";
import { ExampleAfterModelError, generateExampleResume } from "@/lib/ai";
import { trackAiUsage } from "@/lib/ai-usage";
import { checkDailyAiCap } from "@/lib/daily-caps";
import { checkBrief, exampleTemplate } from "@/lib/example-generator";
import { getUserById } from "@/lib/db";
import { usageContext } from "@/lib/free-usage";
import { checkAndRecordRateLimit, refundRateLimit } from "@/lib/rate-limit";
import { publicMessage } from "@/lib/public-error";
import { canUsePremiumAi, PREMIUM_AI_REASON } from "@/lib/limits";

/**
 * "Generate an example" on /examples: a complete made-up resume from a short brief.
 * Premium only: visitors and free accounts get a message and no AI call. Premium: the daily fair-use
 * limit and a burst limit. A failed call gives the try back.
 */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const checked = checkBrief((body as { brief?: unknown } | null)?.brief);
  if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });

  const session = await auth();
  const userId = session?.user ? (session.user as { id: string }).id : null;
  // Premium only (since 18 Dec 2026): visitors and free accounts are told so and no AI runs.
  if (!userId) return NextResponse.json({ error: PREMIUM_AI_REASON.example, signup: true }, { status: 401 });
  const user = await getUserById(userId);
  const ctx = await usageContext(user ?? { id: userId, email: session?.user?.email });
  const gate = canUsePremiumAi(ctx.tier, "example");
  if (!gate.allowed) return NextResponse.json({ error: gate.reason, upgradeRequired: true }, { status: 402 });
  const daily = await checkDailyAiCap(userId, ctx.tier, "example");
  if (!daily.allowed) return NextResponse.json({ error: daily.reason, dailyCap: true }, { status: 429 });
  const burst = await checkAndRecordRateLimit(userId, "example", 5, 10);
  if (!burst.allowed) {
    return NextResponse.json({ error: `Too many requests. Try again in ${burst.retryAfterSeconds}s.` }, { status: 429 });
  }

  try {
    const { value, model, usage } = await generateExampleResume(checked.brief);
    await trackAiUsage({ userId, feature: "example", model, usage });
    return NextResponse.json({ resume: value, template: exampleTemplate(checked.brief) });
  } catch (err) {
    if (err instanceof ExampleAfterModelError) {
      // The model already ran and was paid for, so this try counts: no refund, and it is logged.
      await trackAiUsage({ userId, feature: "example", model: err.model, usage: err.usage });
    } else {
      // The call itself failed before any model output: give the try back.
      await refundRateLimit(userId, "example");
    }
    Sentry.captureException(err);
    return NextResponse.json({ error: publicMessage(err, "Couldn't build an example right now. Try again in a moment.") }, { status: 502 });
  }
}
