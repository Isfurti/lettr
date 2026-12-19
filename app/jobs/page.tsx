import type { Metadata } from "next";
import Link from "next/link";
import { Bell } from "lucide-react";
import { auth } from "@/lib/auth";
import { OG_IMAGE } from "@/lib/og";
import { SiteHeader } from "@/components/SiteHeader";
import { Footer } from "@/components/Footer";
import { MAX_PAGE, PAGE_SIZE, countriesWithJobs, filtersToQuery, parseFilters, searchJobs, topCities } from "@/lib/jobs-search";
import { clearFiltersHref, searchHref } from "@/lib/jobs-filter-links";
import { countryName, toFeedJob } from "@/lib/job-feed";
import { alertQueryFrom } from "@/lib/job-alerts";
import { getSearchProfile } from "@/lib/search-profile";
import { JobRow } from "@/components/jobs/JobRow";
import { FilterSheet } from "@/components/jobs/FilterSheet";
import { SearchFilters, activeFilterCount } from "@/components/jobs/SearchFilters";

type SP = Promise<Record<string, string | string[] | undefined>>;

const TITLE = "Jobs | Lettr";
const DESCRIPTION = "Search open jobs by keyword, place and country. Every job shows where it came from and links to the source to apply.";

export async function generateMetadata({ searchParams }: { searchParams: SP }): Promise<Metadata> {
  const f = parseFilters(await searchParams);
  // Every address names /jobs as its canonical page. Keywords and the narrower filters are also kept out of the index.
  const narrow = Boolean(f.q || f.experience || f.mode || f.type || f.payMin || f.payMax || f.salary || f.posted || f.by || f.sort || f.page > 1);
  return {
    title: TITLE,
    description: DESCRIPTION,
    alternates: { canonical: "/jobs" },
    robots: narrow ? { index: false, follow: true } : undefined,
    openGraph: { images: [OG_IMAGE], title: TITLE, description: DESCRIPTION, url: "/jobs" },
  };
}

const sortLink = "text-xs font-bold rounded-full border px-3 min-h-11 md:min-h-8 inline-flex items-center";

export default async function JobsPage({ searchParams }: { searchParams: SP }) {
  const f = parseFilters(await searchParams);
  const now = new Date();
  // "Show more jobs" keeps the rows already shown and adds a page; the page number says how many pages to show.
  const rows = f.page * PAGE_SIZE;
  // Who is looking is asked at the same time as the searches, and a failed sign-in check shows the public page.
  const sessionP = auth().catch(() => null);
  const [{ jobs, total }, countries, cities, session] = await Promise.all([
    searchJobs(f, now, rows),
    countriesWithJobs(now),
    topCities(f, 6, now),
    sessionP,
  ]);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  const profile = userId ? await getSearchProfile(userId).catch(() => null) : null;
  const filtered = activeFilterCount(f) > 0 || Boolean(f.place);
  const list = jobs.map((j) => toFeedJob(j, now, undefined, profile?.skills));
  const summary = [
    f.q ? ` for ${f.q}` : "",
    f.place ? ` in ${f.place}` : f.country ? ` in ${f.country === "US" ? "the United States" : countryName(f.country)}` : "",
  ].join("");
  // Email alerts do not carry Job type or the pay range yet, so they are left out of the link rather than half-saved.
  const alertHref = `/jobs/alerts${filtersToQuery({ ...f, type: undefined, payMin: undefined, payMax: undefined })}`;
  const alertSkips = Boolean(f.type?.length || f.payMin || f.payMax);

  return (
    <div className="flex-1 flex flex-col bg-cream text-ink">
      <SiteHeader signedIn={Boolean(userId)} active="Jobs" />
      <main className={`flex-1 w-full mx-auto px-4 sm:px-6 py-8 sm:py-10 ${userId ? "max-w-6xl pb-24 sm:pb-10" : "max-w-6xl"}`}>
        <h1 className="sr-only">Jobs</h1>
        <div className="lg:grid lg:grid-cols-[248px_minmax(0,1fr)] lg:gap-x-6 lg:items-start">
          <aside aria-label="Filters" className="mb-4 lg:mb-0">
            {/* A phone gets the Filters button and its bottom sheet; from the desktop width the panel is always open. */}
            <FilterSheet
              query={filtersToQuery(f).replace(/^\?/, "")}
              total={total}
              countries={countries.slice(0, 6).map((c) => ({ code: c, label: c === "US" ? "USA" : countryName(c) }))}
              cities={cities.map((c) => c.city)}
            />
            <div className="hidden lg:block [@media(scripting:none)]:block">
              <SearchFilters f={f} countries={countries} cities={cities} />
            </div>
          </aside>

          <div className="min-w-0 grid gap-3">
            <form action="/jobs" method="get" role="search" className="bg-white border border-rule rounded-2xl p-3.5 flex flex-col sm:flex-row gap-2">
              <label className="sr-only" htmlFor="jobs-q">
                Job title or skill
              </label>
              <input id="jobs-q" name="q" type="search" defaultValue={f.q} maxLength={100} placeholder="Job title or skill" className="sm:flex-[2] rounded-full border border-[#c9c2b0] px-4 py-2.5 text-[13px] bg-white" />
              <label className="sr-only" htmlFor="jobs-place">
                City
              </label>
              <input id="jobs-place" name="place" type="search" defaultValue={f.place} maxLength={80} placeholder="City" className="sm:flex-1 rounded-full border border-[#c9c2b0] px-4 py-2.5 text-[13px] bg-white" />
              {/* The other filters stay when the keywords change. */}
              {f.country && <input type="hidden" name="country" value={f.country} />}
              {f.remote && <input type="hidden" name="remote" value="1" />}
              {f.experience && <input type="hidden" name="experience" value={f.experience.join(",")} />}
              {f.mode && <input type="hidden" name="mode" value={f.mode.join(",")} />}
              {f.type && <input type="hidden" name="type" value={f.type.join(",")} />}
              {f.payMin && <input type="hidden" name="payMin" value={f.payMin} />}
              {f.payMax && <input type="hidden" name="payMax" value={f.payMax} />}
              {f.salary && <input type="hidden" name="salary" value={f.salary.join(",")} />}
              {f.posted && <input type="hidden" name="posted" value={f.posted} />}
              {f.by && <input type="hidden" name="by" value={f.by} />}
              {f.sort && <input type="hidden" name="sort" value={f.sort} />}
              <button type="submit" className="rounded-full bg-gold px-5 min-h-11 md:min-h-10 text-[13px] font-bold">
                Search
              </button>
            </form>

            <section className="bg-white border border-rule rounded-2xl px-4 sm:px-[18px] pt-4 pb-2" aria-labelledby="results-h">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="results-h" className="font-brand font-bold text-lg">
                  {total.toLocaleString("en-US")} {total === 1 ? "job" : "jobs"}
                  {summary}
                </h2>
                {f.q && (
                  <nav aria-label="Sort" className="flex items-center gap-2 text-xs">
                    <span className="text-ink-soft">Sort:</span>
                    <Link href={searchHref(f, { sort: undefined })} rel="nofollow" aria-current={f.sort ? undefined : "true"} className={`${sortLink} ${f.sort ? "border-[#c9c2b0] bg-white" : "bg-ink text-cream border-ink"}`}>
                      Best match
                    </Link>
                    <Link href={searchHref(f, { sort: "new" })} rel="nofollow" aria-current={f.sort ? "true" : undefined} className={`${sortLink} ${f.sort ? "bg-ink text-cream border-ink" : "border-[#c9c2b0] bg-white"}`}>
                      Newest first
                    </Link>
                  </nav>
                )}
              </div>
              <p className="text-xs text-ink-soft mt-1">Apply on the source site. Lettr never sits between you and the employer.</p>

              {list.length === 0 ? (
                <div className="py-6">
                  <p className="font-bold">No jobs match that search.</p>
                  <p className="mt-1 text-[13px] text-ink-soft">Try fewer words, a wider place, or remove a filter.</p>
                  {filtered && (
                    <Link href={clearFiltersHref(f)} className="mt-3 inline-block text-[13px] font-bold text-brand-blue underline">
                      Clear all filters
                    </Link>
                  )}
                </div>
              ) : (
                <ul className="mt-2">
                  {list.map((j) => (
                    <JobRow key={j.slug} job={j} signedIn={Boolean(userId)} />
                  ))}
                </ul>
              )}

              {jobs.length < total && f.page < MAX_PAGE && (
                <div className="border-t border-[#f0ebdd] py-3 text-center">
                  <Link href={`/jobs${filtersToQuery(f, f.page + 1)}`} rel="nofollow" className="inline-flex items-center rounded-full border border-ink px-5 min-h-11 md:min-h-9 text-[13px] font-bold">
                    Show more jobs
                  </Link>
                </div>
              )}
            </section>

            {alertQueryFrom(f) && (
              <section className="bg-white border border-rule rounded-2xl p-4" aria-labelledby="alert-h">
                <h2 id="alert-h" className="text-xs font-bold uppercase tracking-[0.08em] text-ink-soft mb-1.5">
                  Get this search by email
                </h2>
                <p className="text-[13px] leading-relaxed mb-2.5">
                  New jobs{summary}, sent to you.
                </p>
                {alertSkips && <p className="text-xs text-ink-soft mb-2.5">The alert does not use Job type or Pay yet.</p>}
                <Link href={alertHref} className="inline-flex items-center gap-1.5 rounded-full bg-ink text-cream px-3.5 min-h-11 md:min-h-9 text-xs font-bold">
                  <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                  Create alert
                </Link>
              </section>
            )}
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
