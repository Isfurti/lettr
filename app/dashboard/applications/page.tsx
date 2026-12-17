import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin-auth";
import { listApplications, listResumesForUser } from "@/lib/db";
import { displayTitle } from "@/lib/resume-title";
import { MemberShell } from "@/components/profile/MemberShell";
import { getOwnCard } from "@/lib/own-card";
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
  const [me, apps, resumes] = await Promise.all([getOwnCard(userId), listApplications(userId), listResumesForUser(userId)]);
  // Opening the tracker is what starts daily suggestions: the search profile is built from the resume here the first time.
  const profile = await ensureSearchProfile(userId).catch(() => null);
  const suggestedOff = profile ? false : await suggestedJobsOff(userId).catch(() => false);
  const suggested = profile ? await listSuggested(userId).catch(() => []) : [];

  return (
    <MemberShell active="Tracker" me={me} isAdmin={isAdminEmail(session.user.email)}>
      <h1 className="font-brand font-extrabold text-[28px] sm:text-[36px] leading-tight tracking-tight">Applications</h1>
      <p className="text-ink-soft mt-1 mb-6">Every job you&apos;re going for, and what to do next. Free accounts track up to 10 jobs; Premium tracks as many as you like.</p>
      <ApplicationsBoard
        initial={apps}
        suggested={suggested}
        hasProfile={profile !== null}
        suggestedOff={suggestedOff}
        resumes={resumes.map((r) => ({ id: r.id, title: displayTitle({ ...r, data: parseStoredResume(r.data) }) }))}
      />
    </MemberShell>
  );
}
