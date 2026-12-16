import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin-auth";
import { getUserById, listApplications, listResumesForUser } from "@/lib/db";
import { displayTitle } from "@/lib/resume-title";
import { AppSidebar } from "@/components/AppSidebar";
import { formatProDate } from "@/lib/pro-pass";
import { ApplicationsBoard } from "@/components/applications/ApplicationsBoard";
import { parseStoredResume } from "@/lib/resume-version";
import { listSuggested } from "@/lib/matching";
import { ensureSearchProfile } from "@/lib/search-profile";
import { suggestedJobsOff } from "@/lib/job-data";

export const metadata: Metadata = { title: "Applications | Lettr", robots: { index: false } };

export default async function ApplicationsPage() {
  const session = await auth();
  if (!session?.user) redirect("/login?continue=tracker");
  const userId = (session.user as { id: string }).id;
  const [user, apps, resumes] = await Promise.all([getUserById(userId), listApplications(userId), listResumesForUser(userId)]);
  // Opening the tracker is what starts daily suggestions: the search profile is built from the resume here the first time.
  const profile = await ensureSearchProfile(userId).catch(() => null);
  const suggestedOff = profile ? false : await suggestedJobsOff(userId).catch(() => false);
  const suggested = profile ? await listSuggested(userId).catch(() => []) : [];

  return (
    <div className="flex-1 flex flex-col lg:flex-row bg-cream text-ink">
      <AppSidebar
        isAdmin={isAdminEmail(session.user.email)}
        plan={user?.plan ?? "free"}
        proUntil={user?.plan === "pro" && user.pro_until ? formatProDate(user.pro_until) : null}
      />
      <main className="flex-1 min-w-0 px-4 sm:px-8 lg:px-12 py-6 sm:py-10 max-w-[1400px] w-full">
        <h1 className="font-brand font-extrabold text-[32px] sm:text-[44px] leading-tight tracking-tight">Applications</h1>
        <p className="text-lg text-slate mt-1 mb-7">Every job you&apos;re going for, and what to do next. Free accounts track up to 10 jobs; Premium tracks as many as you like.</p>
        <ApplicationsBoard
          initial={apps}
          suggested={suggested}
          hasProfile={profile !== null}
          suggestedOff={suggestedOff}
          resumes={resumes.map((r) => ({ id: r.id, title: displayTitle({ ...r, data: parseStoredResume(r.data) }) }))}
        />
      </main>
    </div>
  );
}
