import { NextResponse } from "next/server";
import { settingsUserId } from "@/lib/settings-auth";
import { setJobAlertsOn } from "@/lib/member-settings";
import { setSuggestedJobsOff, setSuggestedJobsOn } from "@/lib/job-data";
import { checkAndRecordRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "private, no-store" };

/** The two switches under Email and alerts. Send one or both: {"jobAlerts": boolean, "suggestedJobs": boolean}. */
export async function PUT(req: Request) {
  const id = await settingsUserId();
  if (!id)
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: NO_STORE },
    );
  const body = (await req.json().catch(() => null)) as {
    jobAlerts?: unknown;
    suggestedJobs?: unknown;
  } | null;
  const hasAlerts = typeof body?.jobAlerts === "boolean";
  const hasSuggested = typeof body?.suggestedJobs === "boolean";
  if (
    !body ||
    (!hasAlerts && !hasSuggested) ||
    (body.jobAlerts !== undefined && !hasAlerts) ||
    (body.suggestedJobs !== undefined && !hasSuggested)
  ) {
    return NextResponse.json(
      { error: "Invalid request." },
      { status: 400, headers: NO_STORE },
    );
  }
  const limit = await checkAndRecordRateLimit(
    id,
    "settings-preferences",
    60,
    60,
  );
  if (!limit.allowed)
    return NextResponse.json(
      { error: "Too many changes. Try again later." },
      { status: 429, headers: NO_STORE },
    );
  if (hasAlerts) await setJobAlertsOn(id, body.jobAlerts as boolean);
  if (hasSuggested)
    await ((body.suggestedJobs as boolean)
      ? setSuggestedJobsOn(id)
      : setSuggestedJobsOff(id));
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
