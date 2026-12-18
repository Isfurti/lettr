import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { OG_IMAGE } from "@/lib/og";
import { PublicNav } from "@/components/PublicNav";
import { Footer } from "@/components/Footer";
import { getJobBySlug, similarJobs, type JobDetail } from "@/lib/jobs-search";
import { sourceCredit } from "@/lib/jobs/sources";
import { clip } from "@/lib/jobs/normalize";
import { TriangleAlert } from "lucide-react";
import { JobActions } from "@/components/jobs/JobActions";
import { VisitorApply } from "@/components/jobs/VisitorApply";
import { YourMatch } from "@/components/jobs/YourMatch";
import { MAX_SKILLS_COMPARED } from "@/lib/job-match-rules";
import { factsLine } from "@/lib/job-row";
import { formatSalary, postedShort } from "@/lib/job-feed";
import { WORK_MODE_LABEL } from "@/lib/jobs/classify";

// Not built ahead: the first visitor to each job builds it, and it is then kept for an hour. That only works
// while this page lists no addresses to pre-build and never reads who is signed in (whether a job is already
// saved is loaded in the browser, after the page).
export const revalidate = 3600;
export const dynamicParams = true;
export async function generateStaticParams() {
  return [];
}

type Params = Promise<{ slug: string }>;

const load = cache((slug: string) => getJobBySlug(slug));

function isClosed(j: JobDetail, now: Date): boolean {
  return j.status !== "active" || new Date(j.expiresAt).getTime() <= now.getTime();
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const job = await load(slug);
  if (!job || job.status === "hidden") return { title: "Job not found | Lettr", robots: { index: false } };
  const closed = isClosed(job, new Date());
  const title = `${job.title} at ${job.companyName} | Lettr`;
  const description = closed
    ? `This job is closed. See similar open jobs on Lettr.`
    : clip(job.descriptionText?.replace(/\s+/g, " ") ?? `${job.title} at ${job.companyName}. Apply on the source site.`, 155);
  const canonical = `/jobs/${job.canonicalSlug ?? job.slug}`;
  return {
    title,
    description,
    alternates: { canonical },
    // A closed job and a later copy of another job are kept out of search results.
    robots: closed || job.canonicalSlug ? { index: false, follow: true } : undefined,
    openGraph: { images: [OG_IMAGE], title, description, url: canonical },
  };
}

function postedAgo(d: Date, now: Date): string {
  const days = Math.floor((now.getTime() - new Date(d).getTime()) / 86_400_000);
  if (days <= 0) return "Posted today";
  if (days === 1) return "Posted 1 day ago";
  return days < 30 ? `Posted ${days} days ago` : "Posted 30+ days ago";
}

/** Plain text in, paragraphs and bullet lists out. Never HTML: the description is shown as text. */
function Description({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/).map((b) => b.split("\n").filter(Boolean)).filter((b) => b.length);
  return (
    <div className="space-y-4 leading-relaxed">
      {blocks.map((lines, i) =>
        lines.every((l) => l.startsWith("- ")) ? (
          <ul key={i} className="list-disc pl-6 space-y-1">
            {lines.map((l, k) => (
              <li key={k}>{l.slice(2)}</li>
            ))}
          </ul>
        ) : (
          <p key={i} className="whitespace-pre-line">
            {lines.join("\n")}
          </p>
        )
      )}
    </div>
  );
}

export default async function JobPage({ params }: { params: Params }) {
  const { slug } = await params;
  const job = await load(slug);
  if (!job || job.status === "hidden") notFound();
  const now = new Date();
  const credit = sourceCredit(job.source);
  const sourceHref = credit.url ?? job.applyUrl;

  if (isClosed(job, now)) {
    const similar = await similarJobs(job, 6, now);
    return (
      <div className="flex-1 flex flex-col bg-cream text-ink">
        <PublicNav />
        <main className="flex-1 max-w-[800px] mx-auto w-full px-4 sm:px-8 py-10 sm:py-14">
          <p className="text-sm font-extrabold uppercase tracking-[0.12em] text-brand-blue">Job closed</p>
          <h1 className="mt-2 font-brand font-extrabold text-[26px] sm:text-[30px] leading-tight tracking-tight">{job.title}</h1>
          <p className="mt-2 text-lg text-slate">{job.companyName}</p>
          <p className="mt-6 rounded-xl border border-rule bg-white p-5">
            This job is no longer listed by its source, so it is closed here too.
          </p>
          <h2 className="mt-10 font-brand text-2xl font-extrabold">Similar jobs</h2>
          {similar.length === 0 ? (
            <p className="mt-3 text-slate">
              No similar jobs right now. <Link href="/jobs" className="font-bold text-brand-blue underline">Search all jobs</Link>
            </p>
          ) : (
            <ul className="mt-4 grid gap-3">
              {similar.map((j) => (
                <li key={j.id} className="rounded-xl border border-rule bg-white p-4">
                  <Link href={`/jobs/${j.slug}`} className="font-brand text-lg font-extrabold hover:text-brand-blue">
                    {j.title}
                  </Link>
                  <p className="text-slate">
                    {j.companyName}
                    {j.locationText ? ` · ${j.locationText}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </main>
        <Footer />
      </div>
    );
  }

  const similar = await similarJobs(job, 6, now);
  const place = job.locationText ?? "";
  const mode = job.workMode ? WORK_MODE_LABEL[job.workMode as keyof typeof WORK_MODE_LABEL] ?? "" : job.remote ? "Remote" : "";
  const facts = factsLine({
    companyName: job.companyName,
    place,
    mode,
    salary: formatSalary(job.salaryMin, job.salaryMax, job.currency),
  });

  return (
    <div className="flex-1 flex flex-col bg-cream text-ink">
      <PublicNav />
      <main className="flex-1 max-w-6xl mx-auto w-full px-4 sm:px-8 py-10 sm:py-14">
        <Link href="/jobs" className="text-sm font-bold text-brand-blue underline">
          All jobs
        </Link>
        <div className="mt-4 grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 max-w-[800px]">
            {job.scamWarning && (
              <div role="status" className="mb-4 flex items-start gap-2.5 rounded-xl border border-[#f3c4bf] bg-[#fde8e6] px-4 py-3.5 text-sm leading-relaxed">
                <TriangleAlert className="mt-0.5 h-[18px] w-[18px] shrink-0" strokeWidth={2} aria-hidden="true" />
                <p>
                  <b>Be careful with this job.</b> Real employers do not ask you to pay a fee or to move to WhatsApp or Telegram. If this one does, do not pay, and{" "}
                  <a href={`/jobs/${job.slug}?action=report`} rel="nofollow" className="font-bold underline">
                    report it
                  </a>
                  .
                </p>
              </div>
            )}
            <h1 className="font-brand font-extrabold text-[26px] sm:text-[30px] leading-tight tracking-tight">{job.title}</h1>
            <p className="mt-2 text-lg text-slate">{facts}</p>
            <p className="mt-2 text-sm text-slate">
              {postedAgo(job.firstSeenAt, now)} ·{" "}
              <a href={sourceHref} target="_blank" rel="nofollow noopener noreferrer" className="underline">
                Source: {credit.label}
              </a>
            </p>

            <div className="mt-6 flex flex-wrap gap-3" data-job-actions>
              <VisitorApply
                href={job.applyUrl}
                label={`Apply on ${credit.label}`}
                className="rounded-lg bg-gold px-6 py-3 font-extrabold text-ink"
                slug={job.slug}
                title={job.title}
                company={job.companyName}
              />
            </div>
            <div className="mt-3">
              <JobActions slug={job.slug} title={job.title} country={job.countryCode} company={job.companyName} applyUrl={job.applyUrl} applyLabel={`Apply on ${credit.label}`} />
            </div>

            <section className="mt-10" aria-label="Job description">
              {job.descriptionText ? (
                <Description text={job.descriptionText} />
              ) : (
                <p className="text-slate">The source did not send a description. Open the job on {credit.label} to read it.</p>
              )}
              {job.display === "excerpt" && job.descriptionText && (
                <p className="mt-4 text-slate">
                  Lettr shows a short excerpt of this job. The full description is on {credit.label}.{" "}
                  <a href={job.applyUrl} target="_blank" rel="nofollow noopener noreferrer" className="font-bold text-brand-blue underline">
                    Read the full job on {credit.label}
                  </a>
                </p>
              )}
            </section>
          </div>

          <aside className="space-y-4" aria-label="About this job">
            <YourMatch slug={job.slug} skillCount={Math.min(job.skillTokens.length, MAX_SKILLS_COMPARED)} />
            {similar.length > 0 && (
              <section aria-label="Similar jobs" className="rounded-xl border border-rule bg-white p-4">
                <h2 className="font-brand text-lg font-extrabold">Similar jobs</h2>
                <ul className="mt-3 space-y-3">
                  {similar.map((j) => (
                    <li key={j.id}>
                      <Link href={`/jobs/${j.slug}`} className="font-bold hover:text-brand-blue">
                        {j.title}
                      </Link>
                      <p className="text-sm text-slate">
                        {j.companyName}
                        {j.locationText ? ` · ${j.locationText}` : ""} · {postedShort(j.firstSeenAt, now)}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </aside>
        </div>
      </main>
      <Footer />
    </div>
  );
}
