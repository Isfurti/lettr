import { OG_IMAGE } from "@/lib/og";
import type { Metadata } from "next";
import Link from "next/link";
import { serviceViewer } from "@/lib/service-viewer";
import { ServicePage, ServiceSection, ServiceFaq, ServiceCompareLine, ServiceClose, SERVICE_LINK } from "@/components/marketing/ServicePage";
import { ResumeChecker } from "@/components/checker/ResumeChecker";
import { HeroCtas, NoFileStrip, StickySignup } from "@/components/checker/LandingCtas";
import { siteUrl } from "@/lib/site-url";
import { breadcrumbJsonLd, faqPageJsonLd } from "@/lib/json-ld";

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
  const viewer = await serviceViewer();
  return (
    <ServicePage
      wide
      current="/resume-checker"
      signedIn={viewer.signedIn}
      showPremium={viewer.showPremium}
      eyebrow="ATS resume & CV checker · Part of Premium"
      title="See what job sites see."
      intro={
        <p>
          Upload your resume, CV or LinkedIn PDF. Lettr shows you the text hiring software actually reads, checks it for
          common problems, and gives you a score with the fixes that matter.
        </p>
      }
      actions={<HeroCtas />}
      note="Premium · Takes about a minute"
      jsonLd={jsonLd}
      footer={<StickySignup />}
    >
      <ServiceSection id="checker">
        <ResumeChecker initialMode={from === "linkedin" ? "linkedin" : "file"} />
        <NoFileStrip />
      </ServiceSection>

      <ServiceSection title="Good to know">
        <div className="grid lg:grid-cols-[1fr_1.6fr] gap-8">
          <div>
            <p className="text-slate">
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
                  <Link href={href} className={SERVICE_LINK}>
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <ServiceFaq items={FAQ} />
        </div>
      </ServiceSection>

      <ServiceCompareLine />

      <ServiceClose
        title="Check it, fix it, then apply"
        text="Lettr scores your resume, shows what to fix and checks it against the job."
        href="/builder/new"
        label="Build my resume, free"
      />
    </ServicePage>
  );
}
