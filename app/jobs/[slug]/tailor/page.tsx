import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getUserById, listResumesForUser } from "@/lib/db";
import { planAllowances } from "@/lib/free-usage";
import { PLAN_LIMITS, limitTier } from "@/lib/limits";
import { getJobBySlug } from "@/lib/jobs-search";
import { jobContinue } from "@/lib/after-sign-in";
import { clip } from "@/lib/jobs/normalize";
import { displayTitle } from "@/lib/resume-title";
import { parseStoredResume } from "@/lib/resume-version";
import { isAdminEmail } from "@/lib/admin-auth";
import { getOwnCard } from "@/lib/own-card";
import { MemberShell } from "@/components/profile/MemberShell";
import { JobTailor } from "@/components/jobs/JobTailor";

export const metadata: Metadata = { title: "Tailor your resume | Lettr", robots: { index: false, follow: false } };

type Params = Promise<{ slug: string }>;

const isClosed = (j: { status: string; expiresAt: string | Date }) => j.status !== "active" || new Date(j.expiresAt).getTime() <= Date.now();

/**
 * Tailor a resume to one job. Signed in only; free members have no Tailor allowance, so they are sent to the
 * plans page. Reads who is signed in, so unlike the job page it is never cached.
 */
export default async function TailorJobPage({ params }: { params: Params }) {
  const { slug } = await params;
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) {
    const cont = jobContinue(slug, "tailor");
    redirect(cont ? `/login?continue=${encodeURIComponent(cont)}` : "/login");
  }

  const user = await getUserById(userId);
  if (!user) redirect("/login");
  if (PLAN_LIMITS[limitTier(user)].tailor === 0) redirect("/pricing");

  const job = await getJobBySlug(slug);
  if (!job || job.status === "hidden") notFound();
  const closed = isClosed(job);

  const me = await getOwnCard(userId);
  const shell = (body: React.ReactNode) => (
    <MemberShell me={me} isAdmin={isAdminEmail(session?.user?.email)} active="Jobs">
      <div className="max-w-5xl">{body}</div>
    </MemberShell>
  );

  if (closed) {
    return shell(
      <>
        <h1 className="font-brand font-extrabold text-[28px]">This job is closed</h1>
        <p className="mt-3 text-slate">It is no longer listed by its source, so there is nothing to tailor to.</p>
        <Link href="/jobs" className="mt-4 inline-block font-bold text-brand-blue underline">Search all jobs</Link>
      </>
    );
  }

  const resumes = (await listResumesForUser(userId)).filter((r) => !r.parent_id);
  if (resumes.length === 0) {
    return shell(
      <>
        <h1 className="font-brand font-extrabold text-[28px]">Add a resume first</h1>
        <p className="mt-3 text-slate">Tailoring changes a copy of your resume, so you need one to start from.</p>
        <Link href="/dashboard" className="mt-4 inline-block font-bold text-brand-blue underline">Go to your dashboard</Link>
      </>
    );
  }

  const allowances = await planAllowances(user);
  return shell(
    <JobTailor
      slug={job.slug}
      title={job.title}
      company={job.companyName}
      place={job.locationText}
      // The tailor tool reads at most 8,000 characters of a job post (the clip adds three dots).
      jobPost={clip(job.descriptionText ?? "", 7990)}
      isPro={user.plan === "pro"}
      allowance={allowances.tailor}
      period={allowances.period}
      resumes={resumes.map((r) => {
        const data = parseStoredResume(r.data);
        return { id: r.id, title: displayTitle({ ...r, data }), template: r.template, data };
      })}
    />
  );
}
