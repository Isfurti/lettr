import { OG_IMAGE } from "@/lib/og";
import type { Metadata } from "next";
import Link from "next/link";
import { PublicNav } from "@/components/PublicNav";
import { Footer } from "@/components/Footer";
import { ResumeChecker } from "@/components/checker/ResumeChecker";
import { HeroCtas, NoFileStrip, StickySignup } from "@/components/checker/LandingCtas";
import { siteUrl } from "@/lib/site-url";
import { breadcrumbJsonLd, faqPageJsonLd, jsonLdString } from "@/lib/json-ld";

export const metadata: Metadata = {
  title: "ATS Resume Checker for India: Score Your Resume | Lettr",
  description:
    "ATS resume checker for freshers and experienced job seekers in India. Upload your resume, see what hiring software reads, and get an ATS score with fixes. Part of Lettr Premium.",
  alternates: { canonical: "/resume-checker" },
  openGraph: {
    images: [OG_IMAGE],
    title: "ATS Resume & CV Checker | Lettr",
    description: "See what job sites read from your resume or CV, with an ATS score and the fixes that matter. Part of Lettr Premium.",
    url: "/resume-checker",
  },
};

const FAQ = [
  {
    q: "Is it free?",
    a: "The checker is part of Premium, because AI reads your file. The live ATS score inside the resume builder is free for everyone.",
  },
  {
    q: "Do you keep my resume?",
    a: "No. Your file is read once to make the report and then thrown away. It's only saved if you choose to open it in the builder.",
  },
  {
    q: "Why does the text look different from my resume?",
    a: "That's the point: it's the plain text hiring software pulls out of your file. Fancy layouts, tables and icons often come out jumbled or missing.",
  },
  {
    q: "Does this ATS resume checker work for freshers in India?",
    a: "Yes. Freshers and experienced applicants can check a resume with Premium. Upload a PDF or Word file and you get a score and a list of what to fix first.",
  },
  {
    q: "What is an ATS score?",
    a: "It is a rough measure of how easily hiring software can read your resume: clean text, standard headings, contact details, and keywords that match the job. A higher score means fewer things that can go wrong. It is a guide, not a promise of shortlisting.",
  },
  {
    q: "Will it work for Naukri and company career pages?",
    a: "The checks look for the things most job portals and applicant tracking systems struggle with: tables, columns, icons, photos in the wrong place and missing headings. Fixing those helps on Naukri and on company career pages alike.",
  },
  {
    q: "Can I check my LinkedIn profile?",
    a: "Yes. Save your LinkedIn profile as a PDF (More → Save to PDF on your profile) and upload it. You can then turn it into a proper resume in the builder.",
  },
];

export default async function ResumeCheckerPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const { from } = await searchParams;
  const base = siteUrl();
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      name: "Lettr ATS resume checker",
      url: `${base}/resume-checker`,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Any",
      description: metadata.description,
    },
    faqPageJsonLd(FAQ),
    breadcrumbJsonLd(base, [
      { name: "Home", path: "/" },
      { name: "ATS resume checker", path: "/resume-checker" },
    ]),
  ];
  return (
    <div className="flex-1 flex flex-col bg-cream text-ink">
      <PublicNav />
      <main className="flex-1 max-w-[1180px] mx-auto w-full px-4 sm:px-8 lg:px-14 py-10 sm:py-14">
        <div className="max-w-2xl mb-10 rise">
          <p className="inline-flex items-center gap-2 bg-gold-soft text-sm font-bold px-3.5 py-1.5 rounded-full mb-5">
            <span className="w-2 h-2 rounded-full bg-gold-deep" aria-hidden="true" />
            ATS resume &amp; CV checker · Part of Premium
          </p>
          <h1 className="font-brand font-extrabold text-[40px] sm:text-[58px] leading-[1.02] tracking-tight">
            See what job sites see.
          </h1>
          <p className="mt-5 text-lg text-slate leading-relaxed">
            Upload your resume, CV or LinkedIn PDF. Lettr shows you the text hiring software actually reads, checks it for
            common problems, and gives you a score with the fixes that matter.
          </p>
          <HeroCtas />
          <p className="mt-4 text-sm text-slate">Premium · Takes about a minute</p>
        </div>

        <div id="checker" className="scroll-mt-6">
          <ResumeChecker initialMode={from === "linkedin" ? "linkedin" : "file"} />
        </div>
        <NoFileStrip />

        <section className="mt-16 sm:mt-20 grid lg:grid-cols-[1fr_1.6fr] gap-10">
          <div>
            <h2 className="font-brand font-extrabold text-[32px] sm:text-[40px] leading-[1.05] tracking-tight">Good to know</h2>
            <p className="mt-3 text-slate">
              Want to build from scratch instead?{" "}
              <Link href="/builder/new" className="font-bold text-brand-blue hover:underline">
                Open the builder
              </Link>
              .
            </p>
            <p className="mt-5 font-bold">Learn more about ATS</p>
            <ul className="mt-2 space-y-1.5">
              {[
                ["/guides/ats-friendly-resume", "How to make an ATS-friendly resume"],
                ["/guides/ats-resume-checklist", "ATS resume checklist: 15 checks"],
                ["/guides/ats-resume-example", "An ATS resume example you can copy"],
                ["/guides/resume-format-for-freshers", "Resume format for freshers in India"],
                ["/guides/naukri-resume", "How to make a resume that works on Naukri"],
              ].map(([href, label]) => (
                <li key={href}>
                  <Link href={href} className="inline-flex items-center min-h-10 font-bold text-brand-blue hover:underline">
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-col gap-3">
            {FAQ.map((f) => (
              <details key={f.q} className="group bg-white rounded-2xl border border-rule open:border-ink transition-colors">
                <summary className="cursor-pointer list-none flex items-center justify-between gap-4 min-h-14 px-5 py-4 font-bold text-lg [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <span aria-hidden="true" className="shrink-0 w-8 h-8 rounded-full bg-brand-blue-soft text-brand-blue flex items-center justify-center text-xl font-extrabold transition-transform group-open:rotate-45">+</span>
                </summary>
                <p className="px-5 pb-5 -mt-1 text-slate leading-relaxed">{f.a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>
      <Footer />
      <StickySignup />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(jsonLd) }} />
    </div>
  );
}
