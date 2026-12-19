import { NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { ResumePdfDocument } from "@/components/ResumePdfDocument";
import { loadProfileForDownload, SLUG_PATTERN } from "@/lib/member-profile";
import { checkViewer } from "@/lib/profile-viewer";
import type { ResumeData } from "@/lib/types";

export const dynamic = "force-dynamic";

const HEADERS = { "X-Robots-Tag": "noindex, nofollow, noarchive", "Cache-Control": "private, no-store" };

/**
 * The profile's resume as a PDF, for another signed-in member. It is generated here from the same shared fields as the
 * page, so it has no links, and phone and email only when the member switched them on, whatever the saved resume holds.
 */
export async function GET(req: Request) {
  const slug = new URL(req.url).searchParams.get("slug") ?? "";
  if (!SLUG_PATTERN.test(slug)) return NextResponse.json({ error: "Not found" }, { status: 404, headers: HEADERS });
  const viewer = await checkViewer("profile-download");
  if (viewer.kind === "signed_out") return NextResponse.json({ error: "Please sign in." }, { status: 401, headers: HEADERS });
  if (viewer.kind === "unverified") return NextResponse.json({ error: "Please verify your email first." }, { status: 403, headers: HEADERS });
  if (viewer.kind === "limited") return NextResponse.json({ error: "Too many requests. Please try again later." }, { status: 429, headers: { ...HEADERS, "Retry-After": String(viewer.retryAfterSeconds) } });

  const loaded = await loadProfileForDownload(slug, viewer.userId);
  if (!loaded) return NextResponse.json({ error: "Not found" }, { status: 404, headers: HEADERS });

  const buffer = await renderToBuffer(ResumePdfDocument({ resume: loaded.resume as ResumeData, template: loaded.template, footer: false }));
  const name = (loaded.resume.contact.fullName || "resume").replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "") || "resume";
  return new NextResponse(new Uint8Array(buffer), {
    headers: { ...HEADERS, "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name}.pdf"` },
  });
}
