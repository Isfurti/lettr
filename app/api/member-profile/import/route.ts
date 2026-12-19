import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getOwnResumeData } from "@/lib/member-profile";
import { contentFromResume, sectionCounts } from "@/lib/profile-content";
import { checkAndRecordRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * Import from resume, step one: reads one of the member's OWN resumes (never a tailored copy, never someone else's) and answers with what each
 * section holds and the sections as profile content. Nothing is saved and nothing of the member's current text is sent or touched here: the editor
 * merges the chosen sections itself, and the member presses Save changes. Email, phone, photo, date of birth and city are never copied.
 */
export async function POST(req: Request) {
  const session = await auth();
  const id = (session?.user as { id?: string } | undefined)?.id;
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
  const limit = await checkAndRecordRateLimit(id, "member-profile-import", 30, 10);
  if (!limit.allowed) return NextResponse.json({ error: "Too many tries. Please wait a moment." }, { status: 429, headers: { ...NO_STORE, "Retry-After": String(limit.retryAfterSeconds) } });
  if (Number(req.headers.get("content-length") ?? 0) > 4096) return NextResponse.json({ error: "Invalid request." }, { status: 413, headers: NO_STORE });
  const body = (await req.json().catch(() => null)) as { resumeId?: unknown } | null;
  if (!body || typeof body.resumeId !== "string" || body.resumeId.length > 100) return NextResponse.json({ error: "Pick one of your resumes." }, { status: 400, headers: NO_STORE });
  const data = await getOwnResumeData(id, body.resumeId);
  if (!data) return NextResponse.json({ error: "Pick one of your own resumes." }, { status: 400, headers: NO_STORE });
  const imported = contentFromResume(data);
  return NextResponse.json({ imported, counts: sectionCounts(imported) }, { headers: NO_STORE });
}
