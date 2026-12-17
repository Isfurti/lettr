import { NextResponse } from "next/server";
import { settingsUserId } from "@/lib/settings-auth";
import { removeWorkEmail, requestWorkEmail } from "@/lib/member-settings";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "private, no-store" };

/** Send the verification link to a work email. The reply is the same whether or not the address is already used by someone else. */
export async function POST(req: Request) {
  const id = await settingsUserId();
  if (!id)
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: NO_STORE },
    );
  const body = (await req.json().catch(() => null)) as {
    email?: unknown;
  } | null;
  const r = await requestWorkEmail(id, body?.email);
  switch (r.status) {
    case "sent":
      return NextResponse.json({ ok: true }, { headers: NO_STORE });
    case "invalid":
      return NextResponse.json(
        {
          error:
            "Enter one work email address (a company address, not Gmail or similar).",
        },
        { status: 400, headers: NO_STORE },
      );
    case "needs_verified_email":
      return NextResponse.json(
        { error: "Verify your sign-in email first." },
        { status: 403, headers: NO_STORE },
      );
    default:
      return NextResponse.json(
        { error: "Too many tries. Try again tomorrow." },
        { status: 429, headers: NO_STORE },
      );
  }
}

/** Remove the work email and its badge. */
export async function DELETE() {
  const id = await settingsUserId();
  if (!id)
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: NO_STORE },
    );
  await removeWorkEmail(id);
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
