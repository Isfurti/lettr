import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { yourMatch } from "@/lib/job-match";

// Depends on who is signed in, so it must never be prepared at build time.
export const dynamic = "force-dynamic";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

type Ctx = { params: Promise<{ slug: string }> };

/** How many of the job's skills the signed-in member's resume lists. `{ match: null }` when there is nothing honest to say. */
export async function GET(_req: Request, ctx: Ctx) {
  const session = await auth();
  const id = (session?.user as { id?: string } | undefined)?.id;
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { slug } = await ctx.params;
  if (slug.length > 160 || !SLUG.test(slug)) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  return NextResponse.json({ match: await yourMatch(id, slug) });
}
