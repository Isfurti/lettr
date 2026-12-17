import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin-auth";
import { getBirthDate } from "@/lib/db";
import { ADULT_AGE, ageOn, todayInIndia } from "@/lib/age";
import { getOwnProfile } from "@/lib/member-profile";
import { MemberShell } from "@/components/profile/MemberShell";
import { getOwnCard } from "@/lib/own-card";
import Link from "next/link";
import { ProfileSettings } from "@/components/profile/ProfileSettings";
import { JobDataControls } from "@/components/profile/JobDataControls";
import { suggestedJobsOff } from "@/lib/job-data";

export const metadata: Metadata = { title: "Edit profile | Lettr", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ "job-data"?: string }> }) {
  const justDeleted = (await searchParams)["job-data"] === "deleted";
  const session = await auth();
  if (!session?.user) redirect("/login");
  const userId = (session.user as { id: string }).id;
  const [me, own, birth, suggestedOff] = await Promise.all([getOwnCard(userId), getOwnProfile(userId), getBirthDate(userId), suggestedJobsOff(userId)]);
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const origin = host ? `${h.get("x-forwarded-proto") ?? "https"}://${host}` : "";
  const p = own.profile;

  return (
    <MemberShell active="Me" me={me} isAdmin={isAdminEmail(session.user.email)}>
      <div className="flex flex-wrap items-start justify-between gap-3 mb-2">
        <h1 className="font-brand font-extrabold text-[28px] sm:text-[36px] leading-tight tracking-tight">Edit profile</h1>
        {p?.slug && (
          <Link href={`/p/${p.slug}`} className="inline-flex items-center rounded-full border-2 border-ink px-4 min-h-10 text-sm font-bold">
            View profile
          </Link>
        )}
      </div>
      <p className="text-ink-soft mb-6">
        Changes show on your profile for members. Contact details stay hidden. Your profile is a page with your resume that other signed-in Lettr members can open with your link. It is never shown on Google.
      </p>
        <ProfileSettings
          origin={origin}
          initial={{
            exists: Boolean(p),
            slug: p?.slug ?? null,
            resumeId: p?.resume_id ?? null,
            headline: p?.headline ?? "",
            showCity: p?.show_city ?? false,
            showLinks: p?.show_links ?? false,
            hidden: Boolean(p?.hidden_at),
            takenDown: Boolean(p?.disabled_at),
            hiddenReason: own.visibility && !own.visibility.visible ? own.visibility.reason : null,
            under18: Boolean(birth) && ageOn(birth as string, todayInIndia()) < ADULT_AGE,
            resumes: own.resumes,
          }}
        />
        <p className="mt-5 text-sm">
          <Link href="/dashboard/search-profile" className="font-bold text-brand-blue underline">
            Edit your job search profile
          </Link>{" "}
          <span className="text-ink-soft">(what Suggested jobs are picked from)</span>
        </p>
        <JobDataControls suggestedOff={suggestedOff} justDeleted={justDeleted && suggestedOff} />
    </MemberShell>
  );
}
