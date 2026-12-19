import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { createAlert, deleteAlert, listAlerts, updateAlert, describeQuery, type JobAlert } from "@/lib/job-alerts";
import { getUserById } from "@/lib/db";
import { PLAN_LIMITS, limitTier } from "@/lib/limits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** What the browser needs. Never the unsubscribe token or anything about other members. */
function view(a: JobAlert) {
  return {
    id: a.id,
    query: a.query,
    summary: describeQuery(a.query),
    frequency: a.frequency,
    paused: Boolean(a.pausedAt),
    lastSentAt: a.lastSentAt,
    createdAt: a.createdAt,
  };
}

async function memberId(): Promise<string | null> {
  const session = await auth();
  return session?.user ? (session.user as { id: string }).id : null;
}

async function bodyOf(req: Request): Promise<Record<string, unknown>> {
  const b = await req.json().catch(() => null);
  return b && typeof b === "object" ? (b as Record<string, unknown>) : {};
}

/** The member's alerts, with how many their plan allows. */
export async function GET() {
  const userId = await memberId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const [alerts, user] = await Promise.all([listAlerts(userId), getUserById(userId)]);
  const limit = PLAN_LIMITS[limitTier(user)].jobAlerts;
  return NextResponse.json({ alerts: alerts.map(view), limit: Number.isFinite(limit) ? limit : null, emailVerified: Boolean(user?.email_verified) });
}

/** Creates an alert: { q, place, country, remote, frequency }. */
export async function POST(req: Request) {
  const userId = await memberId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await bodyOf(req);
  const res = await createAlert(userId, body, body.frequency);
  switch (res.status) {
    case "created":
      return NextResponse.json({ alert: view(res.alert) }, { status: 201 });
    case "invalid_query":
      return NextResponse.json({ error: "Add a job title or skill, a place or a filter, so the alert has something to look for." }, { status: 400 });
    case "unverified":
      return NextResponse.json({ error: "Please verify your email first. Alerts are sent to it.", verifyRequired: true }, { status: 403 });
    case "limit":
      return NextResponse.json(
        { error: `You can keep ${res.limit} job alerts on the free plan. Delete one, or move to Premium for unlimited alerts.`, upgradeRequired: true },
        { status: 403 }
      );
    default:
      return NextResponse.json({ error: "User not found" }, { status: 404 });
  }
}

/** Pauses, resumes or changes how often an alert is sent: { id, paused?, frequency? }. */
export async function PATCH(req: Request) {
  const userId = await memberId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await bodyOf(req);
  if (typeof body.id !== "string") return NextResponse.json({ error: "Missing alert" }, { status: 400 });
  const alert = await updateAlert(userId, body.id, {
    paused: typeof body.paused === "boolean" ? body.paused : undefined,
    frequency: body.frequency,
  });
  if (!alert) return NextResponse.json({ error: "Alert not found" }, { status: 404 });
  return NextResponse.json({ alert: view(alert) });
}

/** Deletes an alert: { id }. */
export async function DELETE(req: Request) {
  const userId = await memberId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await bodyOf(req);
  if (typeof body.id !== "string") return NextResponse.json({ error: "Missing alert" }, { status: 400 });
  return (await deleteAlert(userId, body.id))
    ? NextResponse.json({ ok: true })
    : NextResponse.json({ error: "Alert not found" }, { status: 404 });
}
