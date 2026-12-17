import { NextResponse } from "next/server";
import { settingsUserId } from "@/lib/settings-auth";
import { checkAndRecordRateLimit } from "@/lib/rate-limit";
import { EXPORT_MAX_BYTES, exportMemberData } from "@/lib/member-data";
import { todayInIndia } from "@/lib/age";

export const dynamic = "force-dynamic";

/** Settings → Your data → Download my data: one JSON file with the member's own account, resumes, tracker and job data. */
export async function GET() {
  const id = await settingsUserId();
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limit = await checkAndRecordRateLimit(id, "member-data-export", 10, 60);
  if (!limit.allowed)
    return NextResponse.json(
      { error: "Too many downloads. Try again later." },
      { status: 429 },
    );
  const data = await exportMemberData(id);
  if (!data)
    return NextResponse.json({ error: "Account not found" }, { status: 404 });
  const body = JSON.stringify(data, null, 2);
  if (Buffer.byteLength(body) > EXPORT_MAX_BYTES) {
    return NextResponse.json(
      {
        error:
          "Your data is too large to download here. Contact support and we'll send it to you.",
      },
      { status: 413 },
    );
  }
  return new NextResponse(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="lettr-my-data-${todayInIndia()}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
