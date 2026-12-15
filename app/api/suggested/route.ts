import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { listSuggested } from "@/lib/matching";

// Depends on who is signed in, so it must never be prepared at build time.
export const dynamic = "force-dynamic";

/** The member's current Suggested jobs. */
export async function GET() {
  const session = await auth();
  const id = (session?.user as { id?: string } | undefined)?.id;
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ suggested: await listSuggested(id) });
}
