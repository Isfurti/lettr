import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin-auth";
import Link from "next/link";
import pool, { getUserById } from "@/lib/db";
import { MemberShell } from "@/components/profile/MemberShell";
import { getOwnCard } from "@/lib/own-card";
import { listAlerts, describeQuery, newJobsText } from "@/lib/job-alerts";
import { PLAN_LIMITS, limitTier } from "@/lib/limits";
import { countriesWithJobs, parseFilters } from "@/lib/jobs-search";
import { countryName } from "@/lib/job-feed";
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
  const [user, me, alerts, countries] = await Promise.all([getUserById(userId), getOwnCard(userId), listAlerts(userId), countriesWithJobs()]);
  const limit = PLAN_LIMITS[limitTier(user)].jobAlerts;
  const alertsOff = Boolean((await pool.query("SELECT alerts_off_at FROM users WHERE id = $1", [userId])).rows[0]?.alerts_off_at);
  // What each alert would have found in its own window; only the first twenty are counted, so a long list stays quick.
  const shown = alerts.slice(0, 20);
  const found = await newJobsText(shown).catch(() => shown.map(() => ""));
  // A country with no listed jobs (a made-up link) is dropped, so the form saves what it says.
  const country = countries.includes(prefill.country) ? prefill.country : "";

  return (
    <MemberShell
      active="Jobs"
      me={me}
      isAdmin={isAdminEmail(session.user.email)}
      countRows={[
        ["Alerts on", alerts.filter((a) => !a.pausedAt).length],
        ["Saved searches", alerts.length],
      ]}
    >
      <h1 className="font-brand font-extrabold text-[28px] sm:text-[36px] leading-tight tracking-tight">Job alerts</h1>
      <p className="text-ink-soft mt-1 mb-6">
        Save a search and we email you the new jobs that match it, daily or weekly. No new jobs means no email.
        {Number.isFinite(limit) ? ` Free accounts keep up to ${limit} alerts; Premium has no limit.` : ""}
      </p>
      {alertsOff && (
        <p role="status" className="mb-6 rounded-xl border-2 border-gold bg-white p-4 font-bold">
          All job alert emails are off. Your alerts are kept but nothing is sent.{" "}
          <Link href="/settings#alerts" className="text-brand-blue underline">
            Turn them on in Settings
          </Link>
        </p>
      )}
      <AlertsManager
        initial={alerts.map((a, i) => ({
          id: a.id,
          summary: describeQuery(a.query),
          frequency: a.frequency,
          paused: Boolean(a.pausedAt),
          detail: found[i] ?? "",
        }))}
        limit={Number.isFinite(limit) ? limit : null}
        emailVerified={Boolean(user?.email_verified)}
        savedTimeZone={(user as { time_zone?: string | null } | undefined)?.time_zone ?? null}
        countryLabel={country ? countryName(country) : ""}
        prefill={{
          q: prefill.q,
          place: prefill.place,
          country,
          remote: prefill.remote,
          experience: prefill.experience ?? [],
          mode: prefill.mode ?? [],
          // Pay bands only apply to India, so they go with a country that was dropped.
          salary: country === "IN" ? (prefill.salary ?? []) : [],
          by: prefill.by ?? "",
        }}
      />
    </MemberShell>
  );
}
