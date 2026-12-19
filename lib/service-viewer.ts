import { auth } from "@/lib/auth";
import { getUserById } from "@/lib/db";

/**
 * Who is reading a public service page. `signedIn` picks the header; `showPremium` is false only for a Premium member, so
 * visitors and free members see the "Premium" tags in the services column.
 */
export async function serviceViewer(): Promise<{
  signedIn: boolean;
  showPremium: boolean;
}> {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) return { signedIn: false, showPremium: true };
  try {
    const user = await getUserById(userId);
    return { signedIn: Boolean(user), showPremium: user?.plan !== "pro" };
  } catch {
    // The database is unreachable: auth() keeps the session, so keep the member header and show the tags rather than a 500.
    return { signedIn: true, showPremium: true };
  }
}
