/**
 * Turns structured data into text that is safe to place inside a
 * <script type="application/ld+json"> tag. Escaping "<" stops any text
 * containing "</script>" from closing the tag early.
 */
export function jsonLdString(data: object | object[]): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export type Crumb = { name: string; path: string };

/** A BreadcrumbList for a page, e.g. Home > Examples > Software Engineer. */
export function breadcrumbJsonLd(baseUrl: string, crumbs: Crumb[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: `${baseUrl}${c.path}`,
    })),
  };
}

/** FAQPage data from question and answer pairs. */
export function faqPageJsonLd(items: { q: string; a: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };
}

/**
 * Who Lettr is, for search engines: one Organization and one WebSite, on the homepage only.
 * Helps Google tie the name "Lettr" to getlettr.com. Add `sameAs` with the real profile links once
 * the accounts exist; never list a profile that does not.
 */
export function organizationJsonLd(
  baseUrl: string,
  o: { legalName?: string; founderName?: string; supportEmail?: string | null; slogan?: string },
) {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${baseUrl}/#organization`,
    name: "Lettr",
    url: baseUrl,
    logo: `${baseUrl}/icons/icon-512.png`,
    ...(o.slogan ? { slogan: o.slogan } : {}),
    ...(o.legalName && o.legalName !== "Lettr" ? { legalName: o.legalName } : {}),
    ...(o.founderName ? { founder: { "@type": "Person", name: o.founderName } } : {}),
    ...(o.supportEmail
      ? { contactPoint: { "@type": "ContactPoint", contactType: "customer support", email: o.supportEmail } }
      : {}),
  };
}

export function webSiteJsonLd(baseUrl: string) {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${baseUrl}/#website`,
    name: "Lettr",
    alternateName: ["Lettr resume builder", "getlettr.com"],
    url: baseUrl,
    publisher: { "@id": `${baseUrl}/#organization` },
  };
}
