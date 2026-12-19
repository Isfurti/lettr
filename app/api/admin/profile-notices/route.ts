import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminApi } from "@/lib/admin-auth";
import { logAdminAction } from "@/lib/db";
import { backfillProfileRows, previewProfileNotices, sendPolicy, sendProfileNotices } from "@/lib/profile-notice";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const Body = z
  .object({ action: z.enum(["preview", "create_rows", "send"]), limit: z.number().int().min(1).max(1000).optional() })
  .strict();

/**
 * Admin only. Nothing calls this by itself. "preview" counts who is waiting, "create_rows" makes hidden profile rows for
 * current members (repeat until done), and "send" emails the notice and sets each member's visible date. "send" does
 * nothing unless PROFILE_NOTICES=send is set, and off production it reaches only NOTICE_TEST_RECIPIENTS.
 */
export async function POST(req: Request) {
  const admin = await requireAdminApi();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Send an action: preview, create_rows or send." }, { status: 400 });
  const { action, limit } = parsed.data;

  if (action === "preview") return NextResponse.json(await previewProfileNotices());
  if (action === "create_rows") {
    const r = await backfillProfileRows({ batchSize: limit });
    await logAdminAction({ adminUserId: admin.id, action: "profile_rows_created", detail: `${r.created} created${r.done ? ", done" : ""}` });
    return NextResponse.json(r);
  }
  if (sendPolicy().mode === "off") {
    return NextResponse.json({ error: "Sending is switched off. Nothing was emailed." }, { status: 409 });
  }
  const r = await sendProfileNotices({ limit }); // the run caps itself (MAX_NOTICES_PER_RUN, time budget); call again until sent is 0
  await logAdminAction({ adminUserId: admin.id, action: "profile_notices_sent", detail: `${r.sent} sent, ${r.skipped} skipped, ${r.failed} failed (${r.policy})` });
  return NextResponse.json(r);
}
