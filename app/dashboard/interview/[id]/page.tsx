import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin-auth";
import { getInterviewSession } from "@/lib/db";
import { MemberShell } from "@/components/profile/MemberShell";
import { getOwnCard } from "@/lib/own-card";
import { InterviewSession } from "@/components/interview/InterviewPractice";

export const metadata: Metadata = {
  title: "Interview practice | Lettr",
  robots: { index: false },
};

export default async function InterviewSessionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login?continue=interview");
  const userId = (session.user as { id: string }).id;
  const { id } = await params;
  const [me, practice] = await Promise.all([
    getOwnCard(userId),
    getInterviewSession(userId, id),
  ]);
  if (!practice) notFound();

  return (
    <MemberShell me={me} isAdmin={isAdminEmail(session.user.email)}>
      <Link
        href="/dashboard/interview"
        className="inline-flex items-center min-h-11 text-sm font-bold text-slate hover:text-ink"
      >
        ← All practice interviews
      </Link>
      <h1 className="font-brand font-extrabold text-[28px] sm:text-[36px] leading-tight tracking-tight mb-6">
        Practice: {practice.role}
      </h1>
      <InterviewSession initial={practice} />
    </MemberShell>
  );
}
