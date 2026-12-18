import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin-auth";
import { getOwnProfile } from "@/lib/member-profile";
import { getOwnCard } from "@/lib/own-card";
import { getMemberSettings } from "@/lib/member-settings";
import { MemberShell } from "@/components/profile/MemberShell";
import { JobDataControls } from "@/components/profile/JobDataControls";
import { DeleteAccountButton } from "@/components/DeleteAccountButton";
import { AccountCard } from "@/components/settings/AccountCard";
import { PreferenceSwitches } from "@/components/settings/PreferenceSwitches";
import { DownloadMyData } from "@/components/settings/DownloadMyData";
import { SectionIcon, type SectionIconName } from "@/components/settings/SectionIcon";

export const metadata: Metadata = {
  title: "Settings | Lettr",
  robots: { index: false },
};
export const dynamic = "force-dynamic";

const NAV: readonly (readonly [string, string, SectionIconName])[] = [
  ["Account", "#account", "account"],
  ["Email and alerts", "#alerts", "alerts"],
  ["Privacy", "#privacy", "privacy"],
  ["Plan", "#plan", "plan"],
  ["Your data", "#data", "data"],
];

const heading = "font-brand font-extrabold text-xl inline-flex items-center gap-2.5";

const card = "bg-white border border-rule rounded-2xl p-5 sm:p-6 scroll-mt-4";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ "job-data"?: string }>;
}) {
  const justDeleted = (await searchParams)["job-data"] === "deleted";
  const session = await auth();
  if (!session?.user) redirect("/login");
  const userId = (session.user as { id: string }).id;
  const [me, settings, own] = await Promise.all([
    getOwnCard(userId),
    getMemberSettings(userId),
    getOwnProfile(userId),
  ]);
  if (!settings) redirect("/login");
  const p = own.profile;
  const hiddenReason =
    own.visibility && !own.visibility.visible ? own.visibility.reason : null;

  return (
    <MemberShell active="Me" me={me} isAdmin={isAdminEmail(session.user.email)}>
      <h1 className="font-brand font-extrabold text-[28px] sm:text-[36px] leading-tight tracking-tight mb-4">
        Settings
      </h1>
      <nav aria-label="Settings sections" className="flex flex-wrap gap-2 mb-6">
        {NAV.map(([t, h, icon]) => (
          <a
            key={h}
            href={h}
            className="rounded-full border border-rule bg-white px-4 min-h-11 inline-flex items-center gap-2 text-sm font-bold hover:border-ink"
          >
            <SectionIcon name={icon} className="w-4 h-4" />
            {t}
          </a>
        ))}
      </nav>
      <div className="grid gap-5">
        <AccountCard
          initial={{
            name: settings.name,
            email: settings.email,
            emailVerified: settings.emailVerified,
            phone: settings.phone,
            workEmail: settings.workEmail,
            workEmailVerified: settings.workEmailVerified,
          }}
        />
        <PreferenceSwitches
          jobAlertsOn={settings.jobAlertsOn}
          suggestedJobsOn={settings.suggestedJobsOn}
        />

        <section
          id="privacy"
          aria-labelledby="settings-privacy"
          className={card}
        >
          <h2 id="settings-privacy" className={heading}>
            <SectionIcon name="privacy" />
            Privacy
          </h2>
          <p className="mt-3">
            {!p
              ? "You have no profile page yet. Nobody can see anything about you."
              : p.hidden_at
                ? "Your profile is hidden. Other members cannot open it."
                : hiddenReason
                  ? "Your profile is not visible to other members right now."
                  : "Your profile can be opened by signed-in Lettr members with your link. It is never shown on Google."}
          </p>
          <p className="mt-3">
            <Link
              href="/dashboard/profile"
              className="font-bold text-brand-blue underline"
            >
              {p ? "Edit profile and who can see it" : "Create a profile"}
            </Link>
          </p>
        </section>

        <section id="plan" aria-labelledby="settings-plan" className={card}>
          <h2 id="settings-plan" className={heading}>
            <SectionIcon name="plan" />
            Plan
          </h2>
          <p className="mt-3">
            {me.plan === "pro"
              ? me.proUntil
                ? `You are on Lettr Premium. Active until ${me.proUntil}.`
                : "You are on Lettr Premium."
              : "You are on the free plan."}
          </p>
          <Link
            href="/pricing"
            className="mt-4 inline-flex items-center rounded-full border border-ink px-5 min-h-11 font-extrabold"
          >
            Manage plan
          </Link>
        </section>

        <section id="data" aria-labelledby="settings-data" className={card}>
          <h2 id="settings-data" className={heading}>
            <SectionIcon name="data" />
            Your data
          </h2>
          <div className="mt-4 grid gap-6">
            <DownloadMyData />
            <JobDataControls
              suggestedOff={!settings.suggestedJobsOn}
              justDeleted={justDeleted && !settings.suggestedJobsOn}
              returnTo="/settings?job-data=deleted#data"
            />
            <div className="border-t border-rule pt-6">
              <h3 className="font-bold">Delete account</h3>
              <p className="text-sm text-ink-soft mt-1 mb-3">
                Removes your account and everything in it for good.
              </p>
              <DeleteAccountButton />
            </div>
          </div>
        </section>
      </div>
    </MemberShell>
  );
}
