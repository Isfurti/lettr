import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin-auth";
import { getUserById, listResumesForUser } from "@/lib/db";
import { displayTitle } from "@/lib/resume-title";
import { PLAN_LIMITS } from "@/lib/limits";
import { usageContext, usedSoFar } from "@/lib/free-usage";
import { MemberShell } from "@/components/profile/MemberShell";
import { getOwnCard } from "@/lib/own-card";
import { LinkedInOptimizer } from "@/components/linkedin/LinkedInOptimizer";
import { linkedinFromResume } from "@/lib/linkedin";
import { parseStoredResume } from "@/lib/resume-version";
import { marketFromCountry, marketOf } from "@/lib/market";

export const metadata: Metadata = {
  title: "LinkedIn profile | Lettr",
  robots: { index: false },
};

export default async function LinkedInPage() {
  const session = await auth();
  if (!session?.user) redirect("/login?continue=linkedin");
  const userId = (session.user as { id: string }).id;
  const [user, rows, me] = await Promise.all([
    getUserById(userId),
    listResumesForUser(userId),
    getOwnCard(userId),
  ]);
  const ctx = await usageContext(
    user ?? { id: userId, email: session.user.email },
  );
  const used = await usedSoFar(ctx, "linkedin");
  const limit = PLAN_LIMITS[ctx.tier].linkedin;
  const originals = rows
    .filter((r) => !r.parent_id)
    .map((r) => ({ ...r, data: parseStoredResume(r.data) }));
  const first = originals[0]?.data;

  return (
    <MemberShell me={me} isAdmin={isAdminEmail(session.user.email)}>
      <h1 className="font-brand font-extrabold text-[28px] sm:text-[36px] leading-tight tracking-tight">
        LinkedIn profile
      </h1>
      <p className="text-ink-soft mt-1 mb-6">
        Get a better headline, About and experience. Lettr cannot read or change
        your LinkedIn page: you paste your text, and copy the result back
        yourself.
      </p>
      {ctx.tier !== "pro" ? (
        <div className="bg-white border border-rule rounded-2xl p-6 sm:p-8 max-w-xl">
          <p className="font-extrabold text-xl">
            The LinkedIn profile tools are a Premium feature
          </p>
          <p className="mt-2 text-slate">
            Get a profile score, stronger headlines, an About rewrite and better
            experience lines, using only what you wrote. Lettr never reads or
            changes your LinkedIn page.
          </p>
          <Link
            href="/pricing"
            className="btn-press mt-5 inline-flex items-center min-h-12 px-7 rounded-full bg-gold text-ink font-extrabold"
          >
            See Premium
          </Link>
        </div>
      ) : (
        <LinkedInOptimizer
          resumes={originals.map((r) => ({
            id: r.id,
            title: displayTitle(r),
            sections: linkedinFromResume(r.data),
          }))}
          defaultRole={first?.experience[0]?.role?.trim() ?? ""}
          defaultMarket={
            (first && marketOf(first.customization)) ||
            marketFromCountry(user?.country_code) ||
            "IN"
          }
          allowance={{
            used,
            limit: Number.isFinite(limit) ? limit : null,
            tier: ctx.tier,
          }}
        />
      )}
    </MemberShell>
  );
}
