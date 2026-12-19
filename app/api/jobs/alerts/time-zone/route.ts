import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import pool, { ensureSchema } from "@/lib/db";
import { validTimeZone } from "@/lib/time-zone";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Saves the member's time zone, from their browser, so job alerts arrive at 10:30 their time: { timeZone: "America/New_York" }. */
export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const userId = (session.user as { id: string }).id;
  const body = await req.json().catch(() => null);
  const zone = validTimeZone(
    body && typeof body === "object"
      ? (body as { timeZone?: unknown }).timeZone
      : null,
  );
  if (!zone)
    return NextResponse.json({ error: "Unknown time zone." }, { status: 400 });
  await ensureSchema();
  await pool.query("UPDATE users SET time_zone = $2 WHERE id = $1", [
    userId,
    zone,
  ]);
  return NextResponse.json({ ok: true, timeZone: zone });
}
