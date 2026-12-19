import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminApi } from "@/lib/admin-auth";
import { getUserById, logAdminAction } from "@/lib/db";
import { dismissProfileReport, setProfileTakedown } from "@/lib/member-profile";

export const dynamic = "force-dynamic";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("takedown"), reason: z.string().trim().min(1).max(500) }).strict(),
  z.object({ action: z.literal("restore") }).strict(),
  z.object({ action: z.literal("dismiss"), reportId: z.string().min(1).max(100) }).strict(),
]);

/** Admin: take a profile down, restore it, or dismiss one report about it. Every action goes to the audit log. */
export async function POST(req: Request, { params }: { params: Promise<{ userId: string }> }) {
  const admin = await requireAdminApi();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { userId } = await params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "A takedown needs a reason." }, { status: 400 });
  const target = await getUserById(userId);
  if (!target) return NextResponse.json({ error: "Member not found" }, { status: 404 });

  const b = parsed.data;
  if (b.action === "dismiss") {
    if (!(await dismissProfileReport(b.reportId, admin.id))) return NextResponse.json({ error: "That report is already handled." }, { status: 404 });
    await logAdminAction({ adminUserId: admin.id, action: "profile_report_dismissed", targetUserId: userId, detail: b.reportId });
    return NextResponse.json({ ok: true });
  }
  const done = await setProfileTakedown(userId, admin.id, b.action === "takedown", b.action === "takedown" ? b.reason : "");
  if (!done) return NextResponse.json({ error: "This member has no profile." }, { status: 404 });
  await logAdminAction({
    adminUserId: admin.id,
    action: b.action === "takedown" ? "profile_taken_down" : "profile_restored",
    targetUserId: userId,
    detail: b.action === "takedown" ? b.reason : undefined,
  });
  return NextResponse.json({ ok: true });
}
