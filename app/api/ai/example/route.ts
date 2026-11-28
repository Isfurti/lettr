import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { auth } from "@/lib/auth";
import { ExampleAfterModelError, generateExampleResume } from "@/lib/ai";
import { trackAiUsage } from "@/lib/ai-usage";
import { anonymousClientKey } from "@/lib/client-key";
import { checkDailyAiCap } from "@/lib/daily-caps";
import { checkBrief, exampleTemplate } from "@/lib/example-generator";
import { getUserById } from "@/lib/db";
import { usageContext } from "@/lib/free-usage";
import { checkAndRecordRateLimit, refundRateLimit } from "@/lib/rate-limit";
import { publicMessage } from "@/lib/public-error";

/**
 * "Generate an example" on /examples: a complete made-up resume from a short brief.
 * Signed in: the daily fair-use limit. Not signed in: one per visitor per day (hashed address)
 * and a site-wide ceiling, the same pattern as the guest rewrite. A failed call gives the try back.
 */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const checked = checkBrief((body as { brief?: unknown } | null)?.brief);
  if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });

  const session = await auth();
  const userId = session?.user ? (session.user as { id: string }).id : null;
  const guestKey = userId ? null : anonymousClientKey(req.headers);

  if (userId) {
    const user = await getUserById(userId);
    const ctx = await usageContext(user ?? { id: userId, email: session?.user?.email });
    const daily = await checkDailyAiCap(userId, ctx.tier, "example");
    if (!daily.allowed) return NextResponse.json({ error: daily.reason, dailyCap: true }, { status: 429 });
    const burst = await checkAndRecordRateLimit(userId, "example", 5, 10);
    if (!burst.allowed) {
      return NextResponse.json({ error: `Too many requests. Try again in ${burst.retryAfterSeconds}s.` }, { status: 429 });
    }
  } else {
    const mine = await checkAndRecordRateLimit(guestKey!, "guest-example", 1, 24 * 60);
    if (!mine.allowed) {
      return NextResponse.json({ error: "You've used today's free example. Create a free account to make more.", signup: true }, { status: 429 });
    }
    const everyone = await checkAndRecordRateLimit("guest-example:all", "guest-example-global", 500, 24 * 60);
    if (!everyone.allowed) {
      await refundRateLimit(guestKey!, "guest-example");
      return NextResponse.json({ error: "Free examples are busy right now. Create a free account to keep going.", signup: true }, { status: 429 });
    }
  }

  try {
    const { value, model, usage } = await generateExampleResume(checked.brief);
    await trackAiUsage({ userId, feature: "example", model, usage });
    return NextResponse.json({ resume: value, template: exampleTemplate(checked.brief) });
  } catch (err) {
    if (err instanceof ExampleAfterModelError) {
      // The model already ran and was paid for, so this try counts: no refund, and it is logged.
      await trackAiUsage({ userId, feature: "example", model: err.model, usage: err.usage });
    } else if (guestKey) {
      // The call itself failed before any model output: give the try back.
      await refundRateLimit(guestKey, "guest-example");
      await refundRateLimit("guest-example:all", "guest-example-global");
    } else if (userId) {
      await refundRateLimit(userId, "example");
    }
    Sentry.captureException(err);
    return NextResponse.json({ error: publicMessage(err, "Couldn't build an example right now. Try again in a moment.") }, { status: 502 });
  }
}
