import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { checkAndRecordRateLimit } from "@/lib/rate-limit";
import { ensureSearchProfile, updateSearchProfile, MAX_LOCATIONS, MAX_SKILLS, MAX_TITLES } from "@/lib/search-profile";

// Depends on who is signed in, so it must never be prepared at build time.
export const dynamic = "force-dynamic";

async function userId() {
  const session = await auth();
  return (session?.user as { id?: string } | undefined)?.id ?? null;
}

/** The member's search profile, built from their resume the first time. `profile` is null when they have no resume yet, or deleted their job data and have not turned Suggested jobs back on. */
export async function GET() {
  const id = await userId();
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ profile: await ensureSearchProfile(id) });
}

const Patch = z
  .object({
    targetTitles: z.array(z.string().max(300)).max(MAX_TITLES * 3).optional(),
    locations: z.array(z.string().max(300)).max(MAX_LOCATIONS * 3).optional(),
    countryCode: z.string().regex(/^[A-Z]{2}$/).nullable().optional(),
    remoteOk: z.boolean().optional(),
    removeSkills: z.array(z.string().max(300)).max(MAX_SKILLS).optional(),
  })
  .strict();

/** Edits the profile: titles, places, country, remote, and removing skills. Skills cannot be added by hand. */
export async function PUT(req: Request) {
  const id = await userId();
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limit = await checkAndRecordRateLimit(id, "search-profile", 60, 10);
  if (!limit.allowed) return NextResponse.json({ error: "Too many changes. Try again in a minute." }, { status: 429 });
  const parsed = Patch.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  const profile = await updateSearchProfile(id, parsed.data);
  if (!profile) return NextResponse.json({ error: "No search profile yet. Add a resume first." }, { status: 404 });
  return NextResponse.json({ profile });
}
