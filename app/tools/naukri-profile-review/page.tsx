import { OG_IMAGE } from "@/lib/og";
import type { Metadata } from "next";
import { serviceViewer } from "@/lib/service-viewer";
import { faqJsonLd } from "@/components/marketing/MarketingPage";
import { ServicePage, ServiceSection, ServiceFaq, ServiceCompareLine, ServiceClose } from "@/components/marketing/ServicePage";
import { NaukriReview } from "@/components/tools/NaukriReview";

export const metadata: Metadata = {
  title: "Free Naukri Profile Review | Lettr",
  description:
    "Paste your Naukri resume headline, summary and key skills and get a free score with what to fix first. Runs in your browser. No account, nothing saved.",
  alternates: { canonical: "/tools/naukri-profile-review" },
  openGraph: { images: [OG_IMAGE], title: "Free Naukri Profile Review", description: "A free score for your Naukri headline, summary and skills.", url: "/tools/naukri-profile-review" },
};

const FAQ = [
  { q: "Is my profile saved or sent anywhere?", a: "No. The review runs in your browser. What you type is not sent to us and is not stored." },
  { q: "Does it use AI?", a: "No. It checks your text against simple rules, so it is instant and free." },
  { q: "Why no length limits?", a: "Naukri doesn't publish limits for the headline, summary or skills, so we don't invent any. The checks are our own advice for what recruiters skim." },
  { q: "Is this connected to Naukri?", a: "No. Lettr is not affiliated with Naukri. You copy text from your profile into the boxes." },
];

export default async function Page() {
  const viewer = await serviceViewer();
  return (
    <ServicePage
      current="/tools/naukri-profile-review"
      signedIn={viewer.signedIn}
      showPremium={viewer.showPremium}
      eyebrow="Free tool"
      title="Naukri profile review"
      intro={<p>Paste your Naukri resume headline, summary and key skills. See what to fix first, in seconds.</p>}
      jsonLd={[faqJsonLd(FAQ)]}
    >
      <ServiceSection>
        <NaukriReview />
      </ServiceSection>
      <ServiceSection title="Questions">
        <ServiceFaq items={FAQ} />
      </ServiceSection>
      <ServiceCompareLine />
      <ServiceClose
        title="Make the resume behind the profile impossible to skip."
        text="Build it free, check it for free, and apply with a resume that reads clean."
        href="/builder/new"
        label="Build my resume, free"
      />
    </ServicePage>
  );
}
