import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin-auth";
import { getUserById } from "@/lib/db";
import { AppSidebar } from "@/components/AppSidebar";
import { formatProDate } from "@/lib/pro-pass";
import { listAlerts, describeQuery } from "@/lib/job-alerts";
import { PLAN_LIMITS, limitTier } from "@/lib/limits";
import { countriesWithJobs, parseFilters } from "@/lib/jobs-search";
import { AlertsManager } from "@/components/jobs/AlertsManager";

// Robots: blocked in robots.txt and kept out of the index here too.
export const metadata: Metadata = { title: "Job alerts | Lettr", robots: { index: false } };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function JobAlertsPage({ searchParams }: { searchParams: SP }) {
  const session = await auth();
  if (!session?.user) redirect("/login?continue=alerts");
  const userId = (session.user as { id: string }).id;
  const raw = await searchParams;
  const prefill = parseFilters(raw);
  const [user, alerts, countries] = await Promise.all([getUserById(userId), listAlerts(userId), countriesWithJobs()]);
  const limit = PLAN_LIMITS[limitTier(user)].jobAlerts;

  return (
    <div className="flex-1 flex flex-col lg:flex-row bg-cream text-ink">
      <AppSidebar
        isAdmin={isAdminEmail(session.user.email)}
        plan={user?.plan ?? "free"}
        proUntil={user?.plan === "pro" && user.pro_until ? formatProDate(user.pro_until) : null}
      />
      <main className="flex-1 min-w-0 px-4 sm:px-8 lg:px-12 py-6 sm:py-10 max-w-[900px] w-full">
        <h1 className="font-brand font-extrabold text-[32px] sm:text-[44px] leading-tight tracking-tight">Job alerts</h1>
        <p className="text-lg text-slate mt-1 mb-7">
          Save a search and we email you the new jobs that match it, daily or weekly. No new jobs means no email.
          {Number.isFinite(limit) ? ` Free accounts keep up to ${limit} alerts; Premium has no limit.` : ""}
        </p>
        <AlertsManager
          initial={alerts.map((a) => ({
            id: a.id,
            summary: describeQuery(a.query),
            frequency: a.frequency,
            paused: Boolean(a.pausedAt),
          }))}
          limit={Number.isFinite(limit) ? limit : null}
          emailVerified={Boolean(user?.email_verified)}
          countries={countries}
          prefill={{ q: prefill.q, place: prefill.place, country: prefill.country, remote: prefill.remote }}
        />
      </main>
    </div>
  );
}
