import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { auth } from "@/lib/auth";
import { getUserById } from "@/lib/db";
import { deleteAccountAskingAboutSubscription } from "@/lib/account-deletion";

// Depends on who is signed in, so it must never be prepared at build time.
export const dynamic = "force-dynamic";

/**
 * Self-serve account deletion. Removes the user row; resumes and activity cascade-delete with it
 * (see deleteUserAccount in lib/db.ts).
 *
 * A member whose Premium plan still renews is asked "End your subscription too?" first. Send
 * `endSubscription: true` to cancel it at Razorpay (no refund of the current period) and delete, or
 * `false` to delete and leave it running. Without an answer the reply is 409 with `needsChoice`.
 */
export async function DELETE(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const userId = (session.user as { id: string }).id;

  const body = await req.json().catch(() => ({}));
  if (body?.confirm !== "DELETE") {
    return NextResponse.json({ error: 'Type DELETE to confirm.' }, { status: 400 });
  }
  const answer = typeof body?.endSubscription === "boolean" ? body.endSubscription : undefined;

  const user = await getUserById(userId);
  if (!user) return NextResponse.json({ error: "Account not found" }, { status: 404 });

  let result;
  try {
    result = await deleteAccountAskingAboutSubscription(userId, answer);
  } catch (err) {
    // A plan may already be cancelled at Razorpay by now. It is marked cancelled here too, so trying again just deletes.
    Sentry.captureException(err, { extra: { userId } });
    return NextResponse.json({ error: "We couldn't delete your account just now. Please try again, or email support." }, { status: 500 });
  }
  if (result.status === "choice_needed") {
    return NextResponse.json(
      {
        error: "You have a Premium plan that renews automatically. Choose what happens to it.",
        needsChoice: true,
        subscriptionIds: result.subscriptionIds,
      },
      { status: 409 }
    );
  }
  if (result.status === "cancel_failed") {
    Sentry.captureException(result.error, { extra: { userId } });
    return NextResponse.json(
      { error: "We couldn't end your subscription right now, so your account is still here. Please try again, or email support." },
      { status: 502 }
    );
  }
  return NextResponse.json({ ok: true, subscription: result.subscription });
}
