import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { getUserById } from "@/lib/db";
import { REPORT_DETAILS_MAX, REPORT_REASONS, createProfileReport } from "@/lib/member-profile";
import { checkAndRecordRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const Body = z
  .object({
    slug: z.string().min(12).max(64),
    reason: z.enum(REPORT_REASONS),
    details: z.string().max(REPORT_DETAILS_MAX).optional(),
  })
  .strict();

/** A signed-in member reports a profile. Five reasons; an admin handles it in /admin/profiles. */
export async function POST(req: Request) {
  const session = await auth();
  const id = (session?.user as { id?: string } | undefined)?.id;
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Pick a reason for the report." }, { status: 400 });
  const user = await getUserById(id);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!user.email_verified) return NextResponse.json({ error: "Verify your email first." }, { status: 403 });
  const limit = await checkAndRecordRateLimit(id, "profile-report", 10, 24 * 60);
  if (!limit.allowed) return NextResponse.json({ error: "You've sent several reports today. We'll look at them." }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } });

  // The answer is the same whether or not the address exists, so this cannot be used to find out which addresses are real.
  await createProfileReport({ slug: parsed.data.slug, reporterId: id, reporterEmail: user.email, reason: parsed.data.reason, details: parsed.data.details ?? "" });
  return NextResponse.json({ ok: true }, { status: 201 });
}
