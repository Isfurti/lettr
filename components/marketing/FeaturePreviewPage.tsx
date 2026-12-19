import Link from "next/link";
import { auth } from "@/lib/auth";
import { siteUrl } from "@/lib/site-url";
import { getUserById } from "@/lib/db";
import type { FeaturePage } from "@/lib/feature-pages";
import { faqJsonLd } from "@/components/marketing/MarketingPage";
import {
  ServicePage,
  ServiceSection,
  ServiceShot,
  ServiceSteps,
  ServiceFaq,
  ServiceCompareLine,
  ServiceClose,
  SERVICE_PRIMARY,
  SERVICE_SECONDARY,
} from "@/components/marketing/ServicePage";

function breadcrumbJsonLd(page: FeaturePage) {
  const base = siteUrl();
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Lettr", item: base },
      { "@type": "ListItem", position: 2, name: page.title, item: `${base}/${page.slug}` },
    ],
  };
}

/** A public page that explains a signed-in tool. Signed-out visitors sign up and come back to the tool. */
export async function FeaturePreviewPage({ page }: { page: FeaturePage }) {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  const user = userId ? await getUserById(userId) : undefined;
  const signedIn = Boolean(user);
  const signupHref = `/signup?continue=${page.continueKey}`;

  return (
    <ServicePage
      current={`/${page.slug}`}
      signedIn={signedIn}
      showPremium={user?.plan !== "pro"}
      eyebrow={page.eyebrow}
      title={page.title}
      intro={<p>{page.intro}</p>}
      jsonLd={[faqJsonLd(page.faq), breadcrumbJsonLd(page)]}
      actions={
        signedIn ? (
          <Link href={page.appHref} className={SERVICE_PRIMARY}>
            {page.openLabel}
          </Link>
        ) : (
          <>
            <Link href={signupHref} className={SERVICE_PRIMARY}>
              {page.signupLabel}
            </Link>
            <Link href={`/login?continue=${page.continueKey}`} className={SERVICE_SECONDARY}>
              I have an account
            </Link>
          </>
        )
      }
      note={page.accessNote}
    >
      <ServiceSection>
        <ServiceShot src={page.image} alt={page.imageAlt} />
      </ServiceSection>

      <ServiceSection title="How it works">
        <ServiceSteps steps={page.steps} />
      </ServiceSection>

      <ServiceSection title="Questions">
        <ServiceFaq items={page.faq} />
      </ServiceSection>

      <ServiceCompareLine />

      <ServiceClose
        title="From Lettr to your offer letter."
        text="Resume, cover letter, interview and job tracker, in one place."
        href={signedIn ? page.appHref : signupHref}
        label={signedIn ? page.openLabel : page.signupLabel}
      />
    </ServicePage>
  );
}
