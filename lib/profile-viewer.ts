import { auth } from "./auth";
import { getUserById } from "./db";
import { checkAndRecordRateLimit } from "./rate-limit";

/** Profile views a member may open in an hour. There is no list of profiles, so this only stops scraping by address. */
export const PROFILE_VIEWS_PER_HOUR = 60;

export type Viewer =
  | { kind: "ok"; userId: string; email: string }
  | { kind: "signed_out" }
  | { kind: "unverified" }
  | { kind: "limited"; retryAfterSeconds: number };

/**
 * Who may look at a profile: a signed-in member with a verified email, within the hourly limit. The profile page and
 * the resume download both ask this, so they cannot drift apart. `endpoint` keeps their counts separate.
 */
export async function checkViewer(endpoint: "profile-view" | "profile-download"): Promise<Viewer> {
  const session = await auth();
  const id = (session?.user as { id?: string } | undefined)?.id;
  if (!id) return { kind: "signed_out" };
  const user = await getUserById(id);
  if (!user) return { kind: "signed_out" };
  if (!user.email_verified) return { kind: "unverified" };
  const limit = await checkAndRecordRateLimit(id, endpoint, PROFILE_VIEWS_PER_HOUR, 60);
  if (!limit.allowed) return { kind: "limited", retryAfterSeconds: limit.retryAfterSeconds };
  return { kind: "ok", userId: id, email: user.email };
}
