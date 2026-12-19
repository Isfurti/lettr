import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdminApi } from "@/lib/admin-auth";
import { logAdminAction } from "@/lib/db";
import { setJobHidden, setJobWarning } from "@/lib/job-admin";

export const dynamic = "force-dynamic";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const Body = z
  .object({ action: z.enum(["hide", "restore", "warn", "unwarn"]) })
  .strict();

const LOG = {
  hide: "job_hidden",
  restore: "job_restored",
  warn: "job_scam_warning_on",
  unwarn: "job_scam_warning_off",
} as const;

/** Admin: hide a job, restore it, or turn its scam-warning banner on or off. Every change goes to the audit log, and the cached job page is refreshed at once. */
export async function POST(
  req: Request,
  ctx: { params: Promise<{ slug: string }> },
) {
  const admin = await requireAdminApi();
  if (!admin)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { slug } = await ctx.params;
  if (slug.length > 160 || !SLUG.test(slug))
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  const { action } = parsed.data;
  const changed =
    action === "hide"
      ? await setJobHidden(slug, true)
      : action === "restore"
        ? await setJobHidden(slug, false)
        : await setJobWarning(slug, action === "warn");
  if (!changed)
    return NextResponse.json(
      {
        error:
          "Nothing to change: the job is missing or already in that state.",
      },
      { status: 409 },
    );
  await logAdminAction({
    adminUserId: admin.id,
    action: LOG[action],
    detail: slug,
  });
  revalidatePath(`/jobs/${slug}`);
  return NextResponse.json({ ok: true });
}
