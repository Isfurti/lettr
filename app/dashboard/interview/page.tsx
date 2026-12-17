import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin-auth";
import {
  getUserById,
  listInterviewSessions,
  listResumesForUser,
} from "@/lib/db";
import { displayTitle } from "@/lib/resume-title";
import { PLAN_LIMITS } from "@/lib/limits";
import { usageContext, usedSoFar } from "@/lib/free-usage";
import { MemberShell } from "@/components/profile/MemberShell";
import { getOwnCard } from "@/lib/own-card";
import { StartInterview } from "@/components/interview/InterviewPractice";
import { parseStoredResume } from "@/lib/resume-version";

export const metadata: Metadata = {
  title: "Interview practice | Lettr",
  robots: { index: false },
};

export default async function InterviewPage() {
  const session = await auth();
  if (!session?.user) redirect("/login?continue=interview");
  const userId = (session.user as { id: string }).id;
  const [user, rows, sessions, me] = await Promise.all([
    getUserById(userId),
    listResumesForUser(userId),
    listInterviewSessions(userId),
    getOwnCard(userId),
  ]);
  const ctx = await usageContext(
    user ?? { id: userId, email: session.user.email },
  );
  const usedSets = await usedSoFar(ctx, "interview");
  const resumes = rows.map((r) => ({ ...r, data: parseStoredResume(r.data) }));
  const defaultRole =
    resumes.map((r) => r.data.experience[0]?.role?.trim()).find(Boolean) ?? "";
  const limit = PLAN_LIMITS[ctx.tier].interviewSets;
  const left = Math.max(0, limit - usedSets);

  return (
    <MemberShell me={me} isAdmin={isAdminEmail(session.user.email)}>
      <h1 className="font-brand font-extrabold text-[28px] sm:text-[36px] leading-tight tracking-tight">
        Interview practice
      </h1>
      <p className="text-ink-soft mt-1 mb-6">
        Practise the questions you&apos;re likely to get, and walk in prepared.
      </p>

      <StartInterview
        resumes={resumes.map((r) => ({ id: r.id, title: displayTitle(r) }))}
        defaultRole={defaultRole}
        limitNote={
          ctx.tier === "free"
            ? left > 0
              ? "Your free practice interview: 6 questions with feedback on each answer."
              : "You've used your free practice interview. Premium gives you 40 a month."
            : ctx.tier === "free_legacy"
              ? `${left} of ${limit} free practice interviews left this month.`
              : `${left} left this month.`
        }
      />

      <section className="mt-10">
        <h2 className="font-brand font-extrabold text-2xl mb-4">
          Your practice interviews
        </h2>
        {sessions.length === 0 ? (
          <p className="text-slate">
            None yet. Your first one takes about 10 minutes.
          </p>
        ) : (
          <ul className="grid sm:grid-cols-2 gap-3">
            {sessions.map((s) => {
              const scored = s.questions.filter((q) => q.feedback);
              const avg = scored.length
                ? Math.round(
                    (scored.reduce((n, q) => n + (q.feedback?.score ?? 0), 0) /
                      scored.length) *
                      10,
                  ) / 10
                : null;
              return (
                <li key={s.id}>
                  <Link
                    href={`/dashboard/interview/${s.id}`}
                    className="block bg-white border border-rule rounded-2xl p-4 hover:border-ink"
                  >
                    <p className="font-extrabold">
                      {s.role}
                      {s.company ? ` · ${s.company}` : ""}
                    </p>
                    <p className="text-sm text-slate mt-1">
                      {scored.length} of {s.questions.length} answered
                      {avg !== null ? ` · average ${avg}/10` : ""} ·{" "}
                      {new Date(s.updated_at).toLocaleDateString("en-GB", {
                        day: "numeric",
                        month: "short",
                      })}
                    </p>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </MemberShell>
  );
}
