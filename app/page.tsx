import type { Metadata } from "next";
import Link from "next/link";
import { PublicNav } from "@/components/PublicNav";
import { Footer } from "@/components/Footer";
import { COMPANY, operatorName } from "@/lib/company";
import { jsonLdString, organizationJsonLd, webSiteJsonLd } from "@/lib/json-ld";
import { siteUrl } from "@/lib/site-url";
import { TAGLINE } from "@/lib/tagline";
import { publicFeed } from "@/lib/job-feed";
import { PublicJobFeed } from "@/components/home/PublicJobFeed";

// Revalidate hourly rather than reading the job feed on every single page load: this is the highest-traffic page.
// Signed-in members never get this page: proxy.ts sends them to /home.
export const revalidate = 3600;

export const metadata: Metadata = {
  title: `${TAGLINE.replace(/\.$/, "")} | Lettr AI Resume & CV Builder`,
  description:
    `${TAGLINE} Free AI resume builder and CV maker. Check your ATS score against any job, rewrite bullet points with AI and write a tailored cover letter.`,
  alternates: { canonical: "/" },
  openGraph: {
    title: `${TAGLINE.replace(/\.$/, "")} | Lettr AI Resume & CV Builder`,
    description: `${TAGLINE} Build an ATS-friendly resume or CV with AI. Instant ATS score, AI bullet rewrites, tailored cover letters.`,
    url: "/",
    siteName: "Lettr",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: `${TAGLINE} Lettr AI Resume & CV Builder`,
    description: `${TAGLINE} Build an ATS-friendly resume or CV with AI. Free to start.`,
  },
};

const WRAP = "max-w-[1280px] mx-auto w-full px-4 sm:px-8 lg:px-14";

export default async function Home() {
  // The jobs band under the hero. Prepared hourly with the rest of the page; a database hiccup just hides it.
  const feed = await publicFeed().catch(() => []);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Lettr",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    slogan: TAGLINE,
    description: `${TAGLINE} AI-assisted resume builder with ATS scoring, AI bullet rewriting, and tailored cover letters.`,
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
      description: "Free plan available; Premium plan with regional pricing",
    },
    publisher: { "@type": "Organization", name: operatorName(), founder: { "@type": "Person", name: COMPANY.founder.name } },
  };

  return (
    <main className="flex-1 flex flex-col bg-cream text-ink overflow-x-clip">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdString([
            jsonLd,
            organizationJsonLd(siteUrl(), {
              legalName: operatorName(),
              founderName: COMPANY.founder.name,
              supportEmail: COMPANY.contactEmail,
              slogan: TAGLINE,
            }),
            webSiteJsonLd(siteUrl()),
          ]),
        }}
      />
      <PublicNav />

      {/* Jobs first, as in the approved home design: the tagline, a job search, real listings, then three steps. */}
      <section className={`${WRAP} pt-8 sm:pt-12 pb-6 sm:pb-8`}>
        <div className="max-w-3xl rise">
          <h1 className="font-brand font-extrabold text-[32px] sm:text-[44px] leading-[1.06] tracking-tight">{TAGLINE}</h1>
          <p className="mt-3 text-base sm:text-lg leading-relaxed text-slate max-w-2xl">
            Jobs, a resume that fits each one, and a tracker that keeps every application in order. Sign in to see jobs picked for you.
          </p>
          <p className="mt-2 text-sm text-ink-soft">
            Also free: an AI resume builder and CV maker. <Link href="/builder/new" className="font-bold text-brand-blue hover:underline">Build my resume</Link> or <Link href="/resume-checker" className="font-bold text-brand-blue hover:underline">get a free resume score</Link>.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link href="/signup" className="inline-flex items-center justify-center min-h-11 px-6 rounded-full bg-ink text-cream font-bold hover:bg-brand-blue">
              Join free
            </Link>
            <Link href="/login" className="inline-flex items-center justify-center min-h-11 px-6 rounded-full bg-white text-ink font-bold border border-rule hover:border-ink">
              Sign in
            </Link>
          </div>
        </div>

        <form action="/jobs" method="get" role="search" className="mt-8 grid gap-2 sm:grid-cols-[2fr_1.2fr_auto] bg-white border border-rule rounded-2xl p-2">
          <label className="sr-only" htmlFor="home-q">Job title or skill</label>
          <input id="home-q" name="q" maxLength={100} placeholder="Job title or skill" className="min-h-11 rounded-xl px-4 bg-cream outline-none focus:ring-2 focus:ring-gold" />
          <label className="sr-only" htmlFor="home-place">City</label>
          <input id="home-place" name="place" maxLength={80} placeholder="City" className="min-h-11 rounded-xl px-4 bg-cream outline-none focus:ring-2 focus:ring-gold" />
          <button type="submit" className="min-h-11 px-6 rounded-xl bg-gold text-ink font-extrabold">
            Search
          </button>
        </form>
      </section>

      {/* Open jobs: real listings, each crediting and linking to its source. */}
      {feed.length > 0 && (
        <section aria-labelledby="open-jobs-h" className={`${WRAP} pb-10 sm:pb-14`}>
          <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
            <div>
              <h2 id="open-jobs-h" className="font-brand font-bold text-[24px] sm:text-[28px] leading-[1.1] tracking-tight">
                Jobs hiring this week
              </h2>
              <p className="mt-1 text-ink-soft text-sm">Look around first. Sign in when you want to save, apply or track.</p>
            </div>
            <Link href="/jobs" className="font-bold text-brand-blue hover:underline min-h-11 inline-flex items-center">
              See all jobs
            </Link>
          </div>
          <PublicJobFeed segments={feed} />
        </section>
      )}

      <section aria-labelledby="how-h" className={`${WRAP} pb-14 sm:pb-20`}>
        <h2 id="how-h" className="sr-only">How Lettr works</h2>
        <ol className="grid gap-3 sm:grid-cols-3">
          {[
            ["Find jobs that fit", "Lettr reads your profile and suggests jobs every day. Search by role, skill or city."],
            ["Tailor your resume", "Match your resume to each job, write the cover letter, practise the interview."],
            ["Track every step", "Save, apply and follow up from one tracker, from Suggested to Offer."],
          ].map(([t, d], i) => (
            <li key={t} className="bg-white border border-rule rounded-2xl p-5">
              <span aria-hidden="true" className="w-8 h-8 rounded-full bg-gold text-ink font-bold flex items-center justify-center text-sm">{i + 1}</span>
              <h3 className="mt-3 font-brand font-bold text-lg">{t}</h3>
              <p className="mt-1 text-sm text-ink-soft">{d}</p>
            </li>
          ))}
        </ol>
      </section>

      <Footer />
    </main>
  );
}
