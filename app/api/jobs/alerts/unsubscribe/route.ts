import { NextResponse } from "next/server";
import { unsubscribeByToken } from "@/lib/job-alerts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * One-click unsubscribe (RFC 8058). The link in the alert email and its List-Unsubscribe header both end in
 * ?token=..., and mail apps POST here without a sign-in. The page's confirm button posts here too. It deletes that one
 * alert, and answers the same when it is already gone, so a repeat or a retry does no harm. Only POST changes anything:
 * a link scanner that opens the address in the email only sees the confirm page.
 */
export async function POST(req: Request) {
  const token = new URL(req.url).searchParams.get("token");
  const result = await unsubscribeByToken(token);
  if (result === "unknown" && !(typeof token === "string" && /^[a-f0-9]{64}$/.test(token))) {
    return NextResponse.json({ error: "This unsubscribe link isn't valid." }, { status: 400 });
  }
  return NextResponse.json({ ok: true, status: result });
}
