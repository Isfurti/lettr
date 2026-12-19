import { NextResponse } from "next/server";
import { settingsUserId } from "@/lib/settings-auth";
import { saveAccount } from "@/lib/member-settings";
import { checkAndRecordRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "private, no-store" };

/** Save name and phone. */
export async function PUT(req: Request) {
  const id = await settingsUserId();
  if (!id)
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: NO_STORE },
    );
  const body = (await req.json().catch(() => null)) as {
    name?: unknown;
    phone?: unknown;
  } | null;
  if (!body || typeof body !== "object")
    return NextResponse.json(
      { error: "Invalid request." },
      { status: 400, headers: NO_STORE },
    );
  const limit = await checkAndRecordRateLimit(id, "settings-account", 30, 60);
  if (!limit.allowed)
    return NextResponse.json(
      { error: "Too many changes. Try again later." },
      { status: 429, headers: NO_STORE },
    );
  const r = await saveAccount(id, body);
  if (!r.ok)
    return NextResponse.json(
      { error: r.error },
      { status: 400, headers: NO_STORE },
    );
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
