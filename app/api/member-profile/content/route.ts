import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { saveContent } from "@/lib/member-profile";
import { checkAndRecordRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "private, no-store" };
/** The text of a profile is at most 64 KB; anything much larger than that is not a profile. */
const BODY_MAX = 256 * 1024;

/** Save what the member wrote for their profile page (Edit profile → Save changes). Only the signed-in member's own profile. */
export async function PUT(req: Request) {
  const session = await auth();
  const id = (session?.user as { id?: string } | undefined)?.id;
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
  const limit = await checkAndRecordRateLimit(id, "member-profile-save", 60, 10);
  if (!limit.allowed) return NextResponse.json({ error: "Too many changes. Please wait a moment." }, { status: 429, headers: { ...NO_STORE, "Retry-After": String(limit.retryAfterSeconds) } });
  if (Number(req.headers.get("content-length") ?? 0) > BODY_MAX) return NextResponse.json({ error: "That is too much text for one profile." }, { status: 413, headers: NO_STORE });
  const body = (await req.json().catch(() => null)) as { content?: unknown; version?: unknown } | null;
  if (!body || typeof body !== "object" || body.content === undefined || !Number.isInteger(body.version) || (body.version as number) < 0 || (body.version as number) > 2147483647) return NextResponse.json({ error: "Invalid request." }, { status: 400, headers: NO_STORE });
  const out = await saveContent(id, body.content, body.version as number);
  if (!out.ok) {
    if (out.error === "invalid") return NextResponse.json({ error: out.message ?? "That didn't look right." }, { status: 400, headers: NO_STORE });
    if (out.error === "taken_down") return NextResponse.json({ error: "Your profile was taken down by Lettr, so it can't be edited. Contact support if you think this is a mistake." }, { status: 403, headers: NO_STORE });
    if (out.error === "changed") return NextResponse.json({ error: "Your profile text was changed somewhere else (another tab or device). Reload this page to see the newest text, then make your change again.", changed: true }, { status: 409, headers: NO_STORE });
    return NextResponse.json({ error: "Create your profile page first." }, { status: 409, headers: NO_STORE });
  }
  return NextResponse.json({ ok: true, content: out.content, version: out.version }, { headers: NO_STORE });
}
