import type { Metadata } from "next";
import Link from "next/link";
import { OG_IMAGE } from "@/lib/og";
import { PublicNav } from "@/components/PublicNav";
import { Footer } from "@/components/Footer";
import { PAGE_SIZE, countriesWithJobs, filtersToQuery, parseFilters, searchJobs } from "@/lib/jobs-search";
import { sourceCredit } from "@/lib/jobs/sources";

type SP = Promise<Record<string, string | string[] | undefined>>;

const TITLE = "Jobs | Lettr";
const DESCRIPTION = "Search open jobs by keyword, place and country. Every job shows where it came from and links to the source to apply.";

export async function generateMetadata({ searchParams }: { searchParams: SP }): Promise<Metadata> {
  const f = parseFilters(await searchParams);
  return {
    title: TITLE,
    description: DESCRIPTION,
    alternates: { canonical: "/jobs" },
    // Plain /jobs is indexed; a search with keywords is not.
    robots: f.q ? { index: false, follow: true } : undefined,
    openGraph: { images: [OG_IMAGE], title: TITLE, description: DESCRIPTION, url: "/jobs" },
  };
}

function postedAgo(d: Date, now: Date): string {
  const days = Math.floor((now.getTime() - new Date(d).getTime()) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "1 day ago";
  if (days < 30) return `${days} days ago`;
  return "30+ days ago";
}

function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

export default async function JobsPage({ searchParams }: { searchParams: SP }) {
  const f = parseFilters(await searchParams);
  const now = new Date();
  const [{ jobs, total }, countries] = await Promise.all([searchJobs(f, now), countriesWithJobs(now)]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const filtered = Boolean(f.q || f.place || f.country || f.remote);

  return (
    <div className="flex-1 flex flex-col bg-cream text-ink">
      <PublicNav />
      <main className="flex-1 max-w-[1000px] mx-auto w-full px-4 sm:px-8 py-10 sm:py-14">
        <h1 className="font-brand font-extrabold text-[36px] sm:text-[48px] leading-[1.05] tracking-tight">Jobs</h1>
        <p className="mt-3 text-lg text-slate">
          {total.toLocaleString("en-US")} open {total === 1 ? "job" : "jobs"}
          {filtered ? " match your search" : ""}. Apply on the source site.
        </p>

        <form action="/jobs" method="get" className="mt-8 grid gap-3 sm:grid-cols-[2fr_1.4fr_1.2fr_auto] items-end" role="search">
          <label className="block text-sm font-bold">
            Keywords
            <input name="q" defaultValue={f.q} maxLength={100} placeholder="Job title or skill" className="mt-1 w-full rounded-lg border border-rule bg-white px-3 py-2.5 font-normal" />
          </label>
          <label className="block text-sm font-bold">
            Place
            <input name="place" defaultValue={f.place} maxLength={80} placeholder="City or region" className="mt-1 w-full rounded-lg border border-rule bg-white px-3 py-2.5 font-normal" />
          </label>
          <label className="block text-sm font-bold">
            Country
            <select name="country" defaultValue={f.country} className="mt-1 w-full rounded-lg border border-rule bg-white px-3 py-2.5 font-normal">
              <option value="">Any country</option>
              {countries.map((c) => (
                <option key={c} value={c}>
                  {countryName(c)}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn-press rounded-lg bg-gold px-5 py-2.5 font-extrabold text-ink shadow-[0_3px_0_var(--gold-deep)]">
            Search
          </button>
          <label className="flex items-center gap-2 text-sm font-bold sm:col-span-4">
            <input type="checkbox" name="remote" value="1" defaultChecked={f.remote} className="h-4 w-4" />
            Remote only
          </label>
        </form>
        {filtered && (
          <p className="mt-4">
            <Link href={`/jobs/alerts${filtersToQuery(f)}`} className="font-bold text-brand-blue underline">
              Email me new jobs for this search
            </Link>
          </p>
        )}

        {jobs.length === 0 ? (
          <div className="mt-10 rounded-xl border border-rule bg-white p-8">
            <p className="font-bold">No jobs match that search.</p>
            <p className="mt-1 text-slate">Try fewer words, a wider place, or remove a filter.</p>
            {filtered && (
              <Link href="/jobs" className="mt-4 inline-block font-bold text-brand-blue underline">
                Clear all filters
              </Link>
            )}
          </div>
        ) : (
          <ul className="mt-10 grid gap-3">
            {jobs.map((j) => {
              const credit = sourceCredit(j.source);
              return (
                <li key={j.id} className="rounded-xl border border-rule bg-white p-5">
                  <h2 className="font-brand text-xl font-extrabold leading-snug">
                    <Link href={`/jobs/${j.slug}`} className="hover:text-brand-blue">
                      {j.title}
                    </Link>
                  </h2>
                  <p className="mt-1 text-slate">
                    {j.companyName}
                    {j.locationText ? ` · ${j.locationText}` : ""}
                    {j.remote ? " · Remote" : ""}
                  </p>
                  <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate">
                    <span>{postedAgo(j.firstSeenAt, now)}</span>
                    <a href={credit.url ?? j.applyUrl} target="_blank" rel="nofollow noopener noreferrer" className="underline">
                      Source: {credit.label}
                    </a>
                  </p>
                </li>
              );
            })}
          </ul>
        )}

        {pages > 1 && (
          <nav className="mt-8 flex items-center justify-between font-bold" aria-label="Pages">
            {f.page > 1 ? (
              <Link href={`/jobs${filtersToQuery(f, f.page - 1)}`} className="text-brand-blue underline" rel="prev">
                Previous
              </Link>
            ) : (
              <span />
            )}
            <span className="text-sm text-slate">
              Page {f.page} of {pages}
            </span>
            {f.page < pages ? (
              <Link href={`/jobs${filtersToQuery(f, f.page + 1)}`} className="text-brand-blue underline" rel="next">
                Next
              </Link>
            ) : (
              <span />
            )}
          </nav>
        )}
      </main>
      <Footer />
    </div>
  );
}
