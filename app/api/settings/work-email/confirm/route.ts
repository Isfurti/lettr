import { NextResponse } from "next/server";
import { settingsUserId } from "@/lib/settings-auth";
import { confirmWorkEmail } from "@/lib/member-settings";
import { checkAndRecordRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "private, no-store" };

/** The button on the confirm page. POST only: opening the emailed link never verifies anything. */
export async function POST(req: Request) {
  const id = await settingsUserId();
  if (!id)
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: NO_STORE },
    );
  const limit = await checkAndRecordRateLimit(id, "work-email-confirm", 10, 60);
  if (!limit.allowed)
    return NextResponse.json(
      { error: "Too many tries. Try again later." },
      { status: 429, headers: NO_STORE },
    );
  const body = (await req.json().catch(() => null)) as {
    token?: unknown;
  } | null;
  if (!(await confirmWorkEmail(id, body?.token))) {
    return NextResponse.json(
      {
        error:
          "This link has expired, was already used, or belongs to another account.",
      },
      { status: 400, headers: NO_STORE },
    );
  }
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
