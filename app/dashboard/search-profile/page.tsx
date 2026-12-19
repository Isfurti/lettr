import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin-auth";
import { getOwnCard } from "@/lib/own-card";
import { ensureSearchProfile } from "@/lib/search-profile";
import { suggestedJobsOff } from "@/lib/job-data";
import { countriesWithJobs } from "@/lib/jobs-search";
import { countryName } from "@/lib/job-feed";
import { MemberShell } from "@/components/profile/MemberShell";
import { SearchProfileEditor } from "@/components/profile/SearchProfileEditor";

export const metadata: Metadata = {
  title: "Your search profile | Lettr",
  robots: { index: false },
};
export const dynamic = "force-dynamic";

/** Edit the search profile Suggested jobs are picked from. */
export default async function SearchProfilePage() {
  const session = await auth();
  if (!session?.user) redirect("/login?continue=search-profile");
  const userId = (session.user as { id: string }).id;
  const [me, profile, off, codes] = await Promise.all([
    getOwnCard(userId),
    ensureSearchProfile(userId).catch(() => null),
    suggestedJobsOff(userId).catch(() => false),
    countriesWithJobs().catch(() => [] as string[]),
  ]);
  const countries = codes
    .map((code) => ({ code, name: countryName(code) }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <MemberShell me={me} isAdmin={isAdminEmail(session.user.email)}>
      <h1 className="font-brand font-extrabold text-[28px] sm:text-[34px] leading-tight tracking-tight">
        Your search profile
      </h1>
      <p className="text-ink-soft mt-1 mb-5">
        What Suggested jobs are picked from. It starts from your resume; change
        it any time.
      </p>
      {profile ? (
        <SearchProfileEditor initial={profile} countries={countries} />
      ) : (
        <p className="bg-white border border-rule rounded-2xl p-5">
          {off ? (
            <>
              Suggested jobs are off because you deleted your job data.{" "}
              <Link
                href="/dashboard/profile"
                className="font-bold text-brand-blue underline"
              >
                Turn them on in your profile settings
              </Link>
              .
            </>
          ) : (
            <>
              There is no search profile yet. Add a resume and Lettr builds it
              for you.{" "}
              <Link
                href="/builder/new"
                className="font-bold text-brand-blue underline"
              >
                Build my resume
              </Link>
            </>
          )}
        </p>
      )}
    </MemberShell>
  );
}
