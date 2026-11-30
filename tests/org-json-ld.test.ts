import { describe, it, expect } from "vitest";
import { organizationJsonLd, webSiteJsonLd, jsonLdString } from "@/lib/json-ld";

const BASE = "https://getlettr.com";

describe("homepage organisation data", () => {
  it("names Lettr and points at the site, logo and publisher", () => {
    const org = organizationJsonLd(BASE, { legalName: "Noonscope Media Pvt. Ltd.", founderName: "Sagar Agarwal", supportEmail: "support@getlettr.com", slogan: "From Lettr to your offer letter." });
    expect(org).toMatchObject({ "@type": "Organization", name: "Lettr", url: BASE, legalName: "Noonscope Media Pvt. Ltd." });
    expect(org.logo).toBe(`${BASE}/icons/icon-512.png`);
    const site = webSiteJsonLd(BASE);
    expect(site.publisher["@id"]).toBe(org["@id"]);
    expect(site.url).toBe(BASE);
  });
  it("never lists profile links it does not have", () => {
    expect(JSON.stringify(organizationJsonLd(BASE, {}))).not.toContain("sameAs");
  });
  it("leaves out legal name when it is just Lettr, and contact when there is no email", () => {
    const org = organizationJsonLd(BASE, { legalName: "Lettr", supportEmail: null });
    expect(org).not.toHaveProperty("legalName");
    expect(org).not.toHaveProperty("contactPoint");
  });
  it("is safe to put in a script tag", () => {
    expect(jsonLdString([organizationJsonLd(BASE, { founderName: "</script><b>" })])).not.toContain("</script>");
  });
});
