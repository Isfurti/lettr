import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Bell } from "lucide-react";
import { auth } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin-auth";
import { getOwnCard } from "@/lib/own-card";
import { listSuggested } from "@/lib/matching";
import { ensureSearchProfile } from "@/lib/search-profile";
import { suggestedJobsOff } from "@/lib/job-data";
import { todayInIndia } from "@/lib/age";
import {
  HOME_TABS,
  countryName,
  homeCountries,
  homeFeed,
  homeSeeAllHref,
  parseHomeCountry,
  parseHomeTab,
  toFeedJob,
  inCountry,
} from "@/lib/job-feed";
import { MemberShell } from "@/components/profile/MemberShell";
import { FeedRows } from "@/components/home/FeedRows";

export const metadata: Metadata = {
  title: "Home | Lettr",
  robots: { index: false },
};
export const dynamic = "force-dynamic";

const ROWS = 10;

const card = "bg-white border border-rule rounded-2xl";
const label =
  "text-xs font-bold uppercase tracking-[0.08em] text-ink-soft mb-1.5";

type SP = Promise<Record<string, string | string[] | undefined>>;

/** The member home from the design: search, Suggested for you, new jobs, and (on a wide screen) alerts and your search profile. */
export default async function MemberHomePage({
  searchParams,
}: {
  searchParams: SP;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login?continue=home");
  const userId = (session.user as { id: string }).id;
  const now = new Date();

  // Opening Home is what starts daily suggestions: the search profile is built from the resume the first time.
  const profile = await ensureSearchProfile(userId).catch(() => null);
  const raw = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const tab = parseHomeTab(one(raw.tab));
  const countries = homeCountries(profile?.countryCode ?? null);
  const country = parseHomeCountry(one(raw.country), profile?.countryCode ?? null);

  const [me, suggestedAll, suggestedOff, fresh] = await Promise.all([
    getOwnCard(userId, now),
    profile ? listSuggested(userId, now).catch(() => []) : Promise.resolve([]),
    profile
      ? Promise.resolve(false)
      : suggestedJobsOff(userId).catch(() => false),
    tab === "for-you"
      ? Promise.resolve([])
      : homeFeed(tab, country, userId, ROWS, now),
  ]);

  const today = todayInIndia(now);
  const suggested = suggestedAll.slice(0, ROWS);
  const newToday = suggestedAll.filter((j) => j.suggestedOn === today).length;
  const resumeSkills = profile?.skills ?? [];
  const rows =
    tab === "for-you"
      ? suggested.map((j) => toFeedJob(j, now, j.matchedTerms, resumeSkills))
      : fresh.map((j) => toFeedJob(j, now, undefined, resumeSkills));
  // The chosen country stays when the tab changes, so Remote and back does not forget it.
  const tabHref = (t: string, c: string) => `/home?tab=${t}&country=${c}`;
  const heading = {
    "for-you": "Jobs for you",
    latest: "Latest jobs",
    remote: "Remote jobs",
    fresher: "Jobs for freshers",
  }[tab];
  const countryTabs = tab === "latest" || tab === "fresher";
  const searchFor = profile
    ? [
        profile.targetTitles[0],
        profile.locations[0]
          ? `${profile.locations[0]}${profile.remoteOk ? " or remote" : ""}`
          : profile.remoteOk
            ? "remote"
            : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  const right = (
    <>
      <section className={`${card} p-4`} aria-labelledby="alerts-h">
        <h2 id="alerts-h" className={label}>
          Job alerts
        </h2>
        <p className="text-[13px] leading-relaxed mb-2.5">
          Get new jobs for your search by email, daily or weekly.
        </p>
        <Link
          href="/jobs/alerts"
          className="inline-flex items-center gap-1.5 rounded-full bg-ink text-cream px-3.5 min-h-11 md:min-h-9 text-xs font-bold"
        >
          <Bell className="w-3.5 h-3.5" aria-hidden="true" />
          Create an alert
        </Link>
      </section>
      {profile && (
        <section className={`${card} p-4`} aria-labelledby="sp-h">
          <h2 id="sp-h" className={label}>
            Your search profile
          </h2>
          <p className="text-[13px] leading-relaxed mb-2">
            Read from your resume. Suggested jobs come from this.
          </p>
          <div className="flex flex-wrap gap-1.5 mb-2.5">
            {[
              ...profile.targetTitles,
              ...profile.skills.slice(0, 4),
              ...profile.locations,
            ].map((c, i) => (
              <span
                key={`${i}-${c}`}
                className="text-[11px] font-bold rounded-lg px-2 py-1 bg-brand-blue-soft text-brand-blue"
              >
                {c}
              </span>
            ))}
          </div>
          <Link
            href="/dashboard/search-profile"
            className="text-xs font-bold underline inline-flex items-center min-h-11 md:min-h-0"
          >
            Edit
          </Link>
        </section>
      )}
    </>
  );

  return (
    <MemberShell
      phoneMenu={false}
      active="Home"
      me={me}
      isAdmin={isAdminEmail(session.user.email)}
      right={right}
    >
      <div className="grid gap-3">
        <form
          action="/jobs"
          method="get"
          role="search"
          className={`${card} p-3.5 flex flex-col sm:flex-row gap-2`}
        >
          <label className="sr-only" htmlFor="home-q">
            Job title or skill
          </label>
          <input
            id="home-q"
            name="q"
            type="search"
            placeholder="Job title or skill"
            className="sm:flex-[2] rounded-full border border-[#c9c2b0] px-4 py-2.5 text-[13px] bg-white"
          />
          <label className="sr-only" htmlFor="home-place">
            Place
          </label>
          <input
            id="home-place"
            name="place"
            type="search"
            placeholder="Place"
            className="sm:flex-1 rounded-full border border-[#c9c2b0] px-4 py-2.5 text-[13px] bg-white"
          />
          <button
            type="submit"
            className="rounded-full bg-gold px-5 min-h-11 md:min-h-10 text-[13px] font-bold"
          >
            Search
          </button>
        </form>

        <section
          className={`${card} px-4 sm:px-[18px] pt-[18px] pb-2`}
          aria-labelledby="feed-h"
        >
          <div className="flex items-baseline justify-between gap-2">
            <h2 id="feed-h" className="font-brand font-bold text-xl">
              {heading}
            </h2>
            {tab === "for-you" && newToday > 0 && (
              <span className="text-[11px] font-bold rounded-full px-2.5 py-1 bg-gold-soft whitespace-nowrap">
                {newToday} new today
              </span>
            )}
          </div>
          {tab === "for-you" && searchFor && (
            <p className="text-[13px] mt-1">
              Showing jobs for <strong>{searchFor}</strong>{" "}
              <Link
                href="/dashboard/search-profile"
                className="font-bold text-brand-blue underline"
              >
                Edit
              </Link>
            </p>
          )}
          <div className="mt-2.5 mb-1 flex flex-wrap items-center justify-between gap-2">
            <nav aria-label="Job feeds" className="flex flex-wrap gap-2">
              {HOME_TABS.map((t) => (
                <Link
                  key={t.id}
                  href={tabHref(t.id, country)}
                  aria-current={t.id === tab ? "page" : undefined}
                  className={`text-xs font-bold rounded-full border px-3.5 min-h-11 md:min-h-9 inline-flex items-center ${
                    t.id === tab
                      ? "bg-ink text-cream border-ink"
                      : "bg-white border-[#c9c2b0]"
                  }`}
                >
                  {t.label}
                </Link>
              ))}
            </nav>
            {countryTabs && (
              <nav
                aria-label="Country"
                className="inline-flex gap-1 p-1 bg-white border border-rule rounded-full"
              >
                {countries.map((c) => (
                  <Link
                    key={c}
                    href={tabHref(tab, c)}
                    aria-current={c === country ? "true" : undefined}
                    className={`text-xs font-bold rounded-full px-3 min-h-11 md:min-h-8 inline-flex items-center ${
                      c === country ? "bg-ink text-cream" : ""
                    }`}
                  >
                    {c === "US" ? "USA" : countryName(c)}
                  </Link>
                ))}
              </nav>
            )}
          </div>
          {rows.length > 0 ? (
            <FeedRows kind={tab === "for-you" ? "suggested" : "new"} phoneRows={3} jobs={rows} />
          ) : tab === "for-you" ? (
            <p className="py-3 text-[13px] text-ink-soft">
              {suggestedOff ? (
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
              ) : !profile ? (
                <>
                  Add a resume and Lettr will suggest jobs that match it every
                  day.{" "}
                  <Link
                    href="/builder/new"
                    className="font-bold text-brand-blue underline"
                  >
                    Build my resume
                  </Link>
                </>
              ) : (
                "No suggestions right now. New ones arrive each day, based on the skills on your resume."
              )}
            </p>
          ) : (
            <p className="py-3 text-[13px] text-ink-soft">
              {tab === "remote"
                ? "No new remote jobs right now."
                : tab === "fresher"
                  ? `No fresher jobs ${inCountry(countryName(country))} right now.`
                  : `No new jobs ${inCountry(countryName(country))} right now.`}
            </p>
          )}
          <div className="border-t border-[#f0ebdd] py-3 text-[13px]">
            {tab === "for-you" ? (
              <Link
                href="/dashboard/applications"
                className="font-bold text-brand-blue"
              >
                See all Suggested in your tracker
              </Link>
            ) : (
              <Link
                href={homeSeeAllHref(tab, country)}
                className="font-bold text-brand-blue"
              >
                See all jobs
              </Link>
            )}
          </div>
        </section>
      </div>
    </MemberShell>
  );
}
