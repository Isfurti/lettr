import { auth } from "@/lib/auth";

/** The signed-in member's id, or null. Every Settings route starts here, so one member can never reach another's settings. */
export async function settingsUserId(): Promise<string | null> {
  const session = await auth();
  return (session?.user as { id?: string } | undefined)?.id ?? null;
}
