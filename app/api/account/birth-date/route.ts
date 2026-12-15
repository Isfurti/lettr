import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { deleteUserAccount, getBirthDate, setBirthDateOnce } from "@/lib/db";
import { checkBirthDate, MIN_AGE } from "@/lib/age";
import { checkAndRecordRateLimit } from "@/lib/rate-limit";

// Depends on who is signed in, so it must never be prepared at build time.
export const dynamic = "force-dynamic";

async function userId() {
  const session = await auth();
  return (session?.user as { id?: string } | undefined)?.id ?? null;
}

/** Whether this member still has to be asked for a date of birth. Never returns the date itself. */
export async function GET() {
  const id = await userId();
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ needed: (await getBirthDate(id)) === null });
}

/**
 * Saves the date of birth once. A date under 16 deletes the account at once, whichever way it was created
 * (Google and LinkedIn sign-up has already made the account by now), and the date is never written down.
 */
export async function POST(req: Request) {
  const id = await userId();
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limit = await checkAndRecordRateLimit(id, "birth-date", 10, 60);
  if (!limit.allowed) return NextResponse.json({ error: "Too many tries. Try again later." }, { status: 429 });

  const body = (await req.json().catch(() => null)) as { birthDate?: unknown } | null;
  const check = checkBirthDate(body?.birthDate);
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });

  const current = await getBirthDate(id);
  if (current === undefined) return NextResponse.json({ error: "Account not found" }, { status: 404 });
  if (current !== null) return NextResponse.json({ error: "Your date of birth is already saved." }, { status: 409 });

  if (check.age < MIN_AGE) {
    await deleteUserAccount(id);
    return NextResponse.json({ ok: true, deleted: true });
  }
  if (!(await setBirthDateOnce(id, check.birthDate))) {
    return NextResponse.json({ error: "Your date of birth is already saved." }, { status: 409 });
  }
  return NextResponse.json({ ok: true, deleted: false, band: check.band });
}
