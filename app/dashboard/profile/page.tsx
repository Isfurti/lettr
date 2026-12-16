import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin-auth";
import { getBirthDate, getUserById } from "@/lib/db";
import { ADULT_AGE, ageOn, todayInIndia } from "@/lib/age";
import { getOwnProfile } from "@/lib/member-profile";
import { formatProDate } from "@/lib/pro-pass";
import { AppSidebar } from "@/components/AppSidebar";
import { ProfileSettings } from "@/components/profile/ProfileSettings";
import { JobDataControls } from "@/components/profile/JobDataControls";
import { suggestedJobsOff } from "@/lib/job-data";

export const metadata: Metadata = { title: "Your profile | Lettr", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ "job-data"?: string }> }) {
  const justDeleted = (await searchParams)["job-data"] === "deleted";
  const session = await auth();
  if (!session?.user) redirect("/login");
  const userId = (session.user as { id: string }).id;
  const [user, own, birth, suggestedOff] = await Promise.all([getUserById(userId), getOwnProfile(userId), getBirthDate(userId), suggestedJobsOff(userId)]);
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const origin = host ? `${h.get("x-forwarded-proto") ?? "https"}://${host}` : "";
  const p = own.profile;

  return (
    <div className="flex-1 flex flex-col lg:flex-row bg-cream text-ink">
      <AppSidebar
        eyebrow="Resume workspace"
        isAdmin={isAdminEmail(session.user.email)}
        plan={user?.plan ?? "free"}
        proUntil={user?.plan === "pro" && user.pro_until ? formatProDate(user.pro_until) : null}
      />
      <main className="flex-1 min-w-0 px-4 sm:px-10 py-6 sm:py-10 max-w-2xl w-full">
        <h1 className="font-brand font-extrabold text-[32px] sm:text-[40px] leading-tight tracking-tight mb-2">Your profile</h1>
        <p className="text-ink-soft mb-8">
          A page with your resume, without your email or phone, that other signed-in Lettr members can open with your link. It is never shown on Google.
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
        <JobDataControls suggestedOff={suggestedOff} justDeleted={justDeleted && suggestedOff} />
      </main>
    </div>
  );
}
