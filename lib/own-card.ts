import pool, { ensureSchema, getUserById } from "./db";
import { getProfileByUser } from "./member-profile";
import { countSuggested } from "./matching";
import { formatProDate, hasPaidPro } from "./pro-pass";

export type OwnCard = {
  name: string;
  headline: string;
  plan: string;
  /** When paid Premium ends, formatted for display. Empty for free members and for Premium given by the Lettr team. */
  proUntil: string | null;
  counts: {
    suggested: number;
    saved: number;
    applied: number;
    interview: number;
  };
};

/** What the left column of a profile page shows about the person looking: who they are and where their job search stands. */
export async function getOwnCard(
  userId: string,
  now: Date = new Date(),
): Promise<OwnCard> {
  await ensureSchema();
  const [user, profile, suggested, tracker] = await Promise.all([
    getUserById(userId),
    getProfileByUser(userId),
    countSuggested(userId, now).catch(() => 0),
    pool.query(
      "SELECT status, COUNT(*)::int AS n FROM job_applications WHERE user_id = $1 AND status IN ('saved', 'applied', 'interview') GROUP BY status",
      [userId],
    ),
  ]);
  const by = new Map<string, number>(
    tracker.rows.map((r: { status: string; n: number }) => [r.status, r.n]),
  );
  return {
    name: (user?.name ?? "").trim() || "Lettr member",
    headline: profile?.headline?.trim() ?? "",
    plan: user?.plan === "pro" ? "pro" : "free",
    proUntil:
      user?.plan === "pro" && user.pro_until && hasPaidPro(user)
        ? formatProDate(user.pro_until)
        : null,
    counts: {
      suggested,
      saved: by.get("saved") ?? 0,
      applied: by.get("applied") ?? 0,
      interview: by.get("interview") ?? 0,
    },
  };
}
