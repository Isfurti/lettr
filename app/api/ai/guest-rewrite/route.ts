import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { PREMIUM_AI_REASON } from "@/lib/limits";

/**
 * The visitor's free AI rewrite was switched off on 18 Dec 2026, when every AI feature became Premium only.
 * The address stays so an old open page gets a clear answer instead of an error, and no AI runs.
 */
export async function POST() {
  const session = await auth();
  if (session?.user) return NextResponse.json({ error: "Use the normal AI button while signed in." }, { status: 400 });
  return NextResponse.json({ error: PREMIUM_AI_REASON.rewrite, signup: true }, { status: 402 });
}
