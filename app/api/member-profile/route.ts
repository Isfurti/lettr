import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { HEADLINE_MAX, deleteProfile, getContactSources, getOwnProfile, saveProfile } from "@/lib/member-profile";
import { checkAndRecordRateLimit } from "@/lib/rate-limit";
import { getBirthDate } from "@/lib/db";
import { ADULT_AGE, ageOn, todayInIndia } from "@/lib/age";

// Depends on who is signed in, so it must never be prepared at build time.
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

async function userId() {
  const session = await auth();
  return (session?.user as { id?: string } | undefined)?.id ?? null;
}

function view(o: Awaited<ReturnType<typeof getOwnProfile>>, under18: boolean, acct: Awaited<ReturnType<typeof getContactSources>>) {
  const p = o.profile;
  return {
    exists: Boolean(p),
    slug: p?.slug ?? null,
    resumeId: p?.resume_id ?? null,
    headline: p?.headline ?? "",
    showCity: p?.show_city ?? false,
    showLinks: p?.show_links ?? false,
    showPhone: p?.show_phone ?? false,
    showEmail: p?.show_email ?? false,
    hidden: Boolean(p?.hidden_at),
    visibleFrom: p?.visible_from ?? null,
    takenDown: Boolean(p?.disabled_at),
    // Why other members can't see it right now, or null when they can.
    hiddenReason: o.visibility && !o.visibility.visible ? o.visibility.reason : null,
    under18,
    hasPhone: acct.hasPhone,
    contactEmail: p?.contact_email ?? "",
    hasContent: p?.content != null,
    resumes: o.resumes,
  };
}

async function isUnder18(id: string): Promise<boolean> {
  const b = await getBirthDate(id);
  return Boolean(b) && ageOn(b as string, todayInIndia()) < ADULT_AGE;
}

/** The member's own profile settings, and the resumes they can choose from. */
export async function GET() {
  const id = await userId();
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(view(await getOwnProfile(id), await isUnder18(id), await getContactSources(id)), { headers: NO_STORE });
}

const Body = z
  .object({
    resumeId: z.string().min(1).max(100).optional(),
    headline: z.string().max(HEADLINE_MAX * 4).optional(),
    showCity: z.boolean().optional(),
    showLinks: z.boolean().optional(),
    showPhone: z.boolean().optional(),
    showEmail: z.boolean().optional(),
    contactEmail: z.string().max(500).nullable().optional(),
    hidden: z.boolean().optional(),
  })
  .strict();

/** Makes the profile on the first save, then changes only the fields sent. */
export async function PUT(req: Request) {
  const id = await userId();
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "That didn't look right. Please check and try again." }, { status: 400 });
  const limit = await checkAndRecordRateLimit(id, "member-profile-save", 60, 10);
  if (!limit.allowed) return NextResponse.json({ error: "Too many changes. Please wait a moment." }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } });

  const out = await saveProfile(id, parsed.data);
  if (!out.ok) {
    const error =
      out.error === "no_resume" ? "Make a resume first, then you can share it as a profile."
      : out.error === "birth_date_needed" ? "Tell us your date of birth first, then you can share a profile or show contact details."
      : out.error === "under_18" ? "Contact details can only be shown on a profile from age 18."
      : out.error === "contact_email_needed" ? "Add a contact email first, then you can show it on your profile."
      : out.error === "bad_contact_email" ? "That doesn't look like an email address."
      : "Pick one of your own resumes.";
    return NextResponse.json({ error }, { status: 400 });
  }
  return NextResponse.json(view(await getOwnProfile(id), await isUnder18(id), await getContactSources(id)), { status: out.created ? 201 : 200, headers: NO_STORE });
}

/** Deletes the profile page. The address stops working for good. */
export async function DELETE() {
  const id = await userId();
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if ((await deleteProfile(id)) === "taken_down") {
    return NextResponse.json({ error: "Your profile was taken down by Lettr, so it can't be deleted. Contact support if you think this is a mistake." }, { status: 403, headers: NO_STORE });
  }
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
