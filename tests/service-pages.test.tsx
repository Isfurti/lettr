import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";

const state: { user: { id: string; plan?: string } | null } = { user: null };
vi.mock("@/lib/auth", () => ({
  auth: async () => (state.user ? { user: state.user } : null),
}));
vi.mock("@/lib/db", () => ({
  getUserById: async (id: string) =>
    state.user && id === state.user.id ? { id, plan: "free" } : undefined,
}));
// The header and footer have their own tests; here they are markers so the page shape is what is checked.
vi.mock("@/components/SiteHeader", () => ({
  SiteHeader: ({ signedIn }: { signedIn: boolean }) => (
    <header data-testid="site-header" data-signed-in={String(signedIn)} />
  ),
}));
vi.mock("@/components/checker/ResumeChecker", () => ({
  ResumeChecker: () => <div data-testid="checker-tool" />,
}));
vi.mock("@/components/checker/LandingCtas", () => ({
  HeroCtas: () => <a href="#checker">Check my resume</a>,
  NoFileStrip: () => null,
  StickySignup: () => <div data-testid="sticky" />,
}));
vi.mock("@/components/marketing/BulletWriterTool", () => ({
  BulletWriterTool: () => <div data-testid="bullet-tool" />,
}));
vi.mock("@/components/tools/NaukriReview", () => ({
  NaukriReview: () => <div data-testid="naukri-tool" />,
}));
vi.mock("@/components/Footer", () => ({
  Footer: () => <footer data-testid="footer" />,
}));

import {
  ServicePage,
  ServiceFaq,
  ServiceSteps,
  ServiceClose,
  ServiceCompareLine,
} from "@/components/marketing/ServicePage";
import { FeaturePreviewPage } from "@/components/marketing/FeaturePreviewPage";
import { FEATURE_PAGES } from "@/lib/feature-pages";

// Lettr prices only: example copy such as "₹4.2 Cr" on the bullet page is allowed.
const PRICE =
  /\$\s?\d|\bUSD\b|\bINR\b|per month|\/mo(nth)?\b|₹\s?\d[\d,]*\s*(\/|per )/i;

describe("ServicePage layout", () => {
  it("shows the shared header, a navy hero with a gold pill, then the footer", () => {
    const html = renderToStaticMarkup(
      <ServicePage
        showPremium
        signedIn
        eyebrow="Premium tool"
        title="Cover letter writer"
        intro={<p>Intro</p>}
        note="A note"
      >
        <p>body</p>
      </ServicePage>,
    );
    expect(html).toContain('data-signed-in="true"');
    expect(html).toContain("bg-ink");
    expect(html).toContain("bg-gold text-ink");
    expect(html).toContain("Premium tool");
    expect(html).toContain("<h1");
    expect(html).toContain("A note");
    expect(html.indexOf("site-header")).toBeLessThan(html.indexOf("<h1"));
    expect(html.indexOf("<h1")).toBeLessThan(html.indexOf("footer"));
  });

  it("passes a visitor through to the header as signed out", () => {
    const html = renderToStaticMarkup(
      <ServicePage
        showPremium
        signedIn={false}
        eyebrow="Free tool"
        title="T"
        intro="i"
      >
        x
      </ServicePage>,
    );
    expect(html).toContain('data-signed-in="false"');
  });

  it("escapes < in JSON-LD so a page cannot close the script tag", () => {
    const html = renderToStaticMarkup(
      <ServicePage
        showPremium
        signedIn={false}
        eyebrow="e"
        title="T"
        intro="i"
        jsonLd={{ name: "</script><b>" }}
      >
        x
      </ServicePage>,
    );
    expect(html).toContain("\\u003c/script>");
    expect(html).not.toContain("</script><b>");
  });

  it("FAQ cards open on tap and steps are numbered cards", () => {
    const faq = renderToStaticMarkup(
      <ServiceFaq items={[{ q: "Q1", a: "A1" }]} />,
    );
    expect(faq).toContain("<details");
    expect(faq).toContain("rounded-2xl");
    const steps = renderToStaticMarkup(
      <ServiceSteps
        steps={[
          { t: "One", b: "b1" },
          { t: "Two", b: "b2" },
        ]}
      />,
    );
    expect(steps).toContain("<ol");
    expect(steps).toContain("border-rule");
  });

  it("the compare line points to Free vs Premium and the closing card has a gold button", () => {
    expect(renderToStaticMarkup(<ServiceCompareLine />)).toContain(
      'href="/pricing/compare"',
    );
    const close = renderToStaticMarkup(
      <ServiceClose title="t" text="x" href="/signup" label="Go" />,
    );
    expect(close).toContain('href="/signup"');
    expect(close).toContain("bg-gold");
    expect(close).toContain("min-h-12");
  });
});

describe("FeaturePreviewPage on the new layout", () => {
  beforeEach(() => {
    state.user = null;
  });

  for (const page of FEATURE_PAGES) {
    it(`${page.slug}: visitor sees sign up, FAQ, steps, compare line; no price`, async () => {
      const html = renderToStaticMarkup(await FeaturePreviewPage({ page }));
      expect(html).toContain(page.title);
      expect(html).toContain(`/signup?continue=${page.continueKey}`);
      expect(html).toContain("I have an account");
      expect(html).toContain(page.accessNote);
      for (const s of page.steps) expect(html).toContain(s.t);
      for (const f of page.faq) expect(html).toContain(f.q);
      expect(html).toContain("/pricing/compare");
      expect(html).toContain("From Lettr to your offer letter.");
      expect(html).not.toMatch(PRICE);
    });

    it(`${page.slug}: a member gets the open button, not sign up`, async () => {
      state.user = { id: "u1" };
      const html = renderToStaticMarkup(await FeaturePreviewPage({ page }));
      expect(html).toContain('data-signed-in="true"');
      expect(html).toContain(`href="${page.appHref}"`);
      expect(html).not.toContain("I have an account");
    });
  }
});

describe("the other service pages, rendered", () => {
  beforeEach(() => {
    state.user = null;
  });

  it("ATS checker: hero with checker buttons, tool, FAQ, sticky sign-up for visitors, no price", async () => {
    const mod = await import("@/app/resume-checker/page");
    const html = renderToStaticMarkup(
      await mod.default({ searchParams: Promise.resolve({}) }),
    );
    expect(html).toContain("See what job sites see.");
    expect(html).toContain("Check my resume");
    expect(html).toContain('data-testid="checker-tool"');
    expect(html).toContain("Is it free?");
    expect(html).toContain("sticky");
    expect(html).toContain("/pricing/compare");
    expect(html).toContain("Check it, fix it, then apply");
    expect(html).toContain(
      "Lettr scores your resume, shows what to fix and checks it against the job.",
    );
    expect(html).toContain("application/ld+json");
    expect(html).not.toMatch(PRICE);
  });

  it("cover letter writer: visitor and member buttons, 10 designs, compare line", async () => {
    const mod = await import("@/app/tools/cover-letter-writer/page");
    const visitor = renderToStaticMarkup(await mod.default());
    expect(visitor).toContain("Write my cover letter");
    expect(visitor).toContain("Build my resume first");
    expect(visitor).toContain("10 letter designs");
    expect(visitor).toContain("The four-part cover letter");
    expect(visitor).toContain("/pricing/compare");
    expect(visitor).not.toMatch(PRICE);
    state.user = { id: "u1" };
    const member = renderToStaticMarkup(await mod.default());
    expect(member).toContain("Open cover letter writer");
    expect(member).not.toContain("Write my cover letter");
  });

  it("bullet writer and Naukri review: tool, FAQ, compare line, closing card, no price", async () => {
    const bullet = renderToStaticMarkup(
      await (await import("@/app/tools/bullet-writer/page")).default(),
    );
    expect(bullet).toContain('data-testid="bullet-tool"');
    expect(bullet).toContain("The formula: verb + what you did + result");
    expect(bullet).toContain("/pricing/compare");
    expect(bullet).toContain("Write the whole resume this way");
    expect(bullet).not.toMatch(PRICE);
    const naukri = renderToStaticMarkup(
      await (await import("@/app/tools/naukri-profile-review/page")).default(),
    );
    expect(naukri).toContain('data-testid="naukri-tool"');
    expect(naukri).toContain("Is my profile saved or sent anywhere?");
    expect(naukri).toContain("/pricing/compare");
    expect(naukri).not.toMatch(PRICE);
  });
});

describe("member phone footer room", () => {
  it("a member gets room under the footer for the floating bar; a visitor does not", () => {
    const member = renderToStaticMarkup(
      <ServicePage showPremium signedIn eyebrow="e" title="T" intro="i">
        x
      </ServicePage>,
    );
    expect(member).toContain("pb-24 sm:pb-0");
    const visitor = renderToStaticMarkup(
      <ServicePage showPremium signedIn={false} eyebrow="e" title="T" intro="i">
        x
      </ServicePage>,
    );
    expect(visitor).not.toContain("pb-24");
  });

  it("NaukriReview adds no outer padding of its own (the page section supplies it)", () => {
    const src = readFileSync("components/tools/NaukriReview.tsx", "utf8");
    expect(src).not.toContain("max-w-[1100px]");
  });
});

describe("every public service page uses the new layout", () => {
  const FILES = [
    "app/resume-checker/page.tsx",
    "app/tools/cover-letter-writer/page.tsx",
    "app/tools/bullet-writer/page.tsx",
    "app/tools/naukri-profile-review/page.tsx",
    "components/marketing/FeaturePreviewPage.tsx",
  ];
  for (const f of FILES) {
    it(`${f} uses ServicePage and not the old shell`, () => {
      const src = readFileSync(f, "utf8");
      expect(src).toContain("ServicePage");
      expect(src).not.toMatch(/<MarketingPage|<PublicNav|<CtaBand/);
    });
  }

  it("the four FeaturePreviewPage slugs all render through it", () => {
    for (const slug of [
      "linkedin-optimizer",
      "interview-practice",
      "resignation-letters",
      "job-tracker",
    ]) {
      expect(readFileSync(`app/${slug}/page.tsx`, "utf8")).toContain(
        "FeaturePreviewPage",
      );
    }
  });
});

describe("the services column", () => {
  it("lists every service, marks the current page, tags AI services for non-Premium readers", () => {
    const h = renderToStaticMarkup(
      <ServicePage
        showPremium
        signedIn={false}
        current="/interview-practice"
        eyebrow="e"
        title="T"
        intro="i"
      >
        x
      </ServicePage>,
    );
    // Phone row and tablet column both carry the list.
    expect(h.match(/aria-label="Services"/g)).toHaveLength(2);
    expect(h).toContain('href="/job-tracker"');
    expect(h).toContain('href="/tools/cover-letter-writer"');
    expect(h).toContain('href="/builder/new"');
    expect(h).not.toMatch(/linkedin|naukri/i);
    // Public pages, not the member app: the interview link is the sales page.
    expect(h).toContain('href="/interview-practice"');
    expect(h).not.toContain('href="/dashboard/interview"');
    expect(h.match(/aria-current="page"/g)).toHaveLength(2);
    expect(h.match(/>Premium</g)).toHaveLength(8);
    expect(h).toContain("hidden lg:block");
    expect(h).toContain("lg:hidden");
    expect(h).toContain("min-h-11");
  });

  it("a Premium member sees no tags, and a page outside the list marks nothing", () => {
    const h = renderToStaticMarkup(
      <ServicePage
        signedIn
        showPremium={false}
        current="/tools/naukri-profile-review"
        eyebrow="e"
        title="T"
        intro="i"
      >
        x
      </ServicePage>,
    );
    expect(h).not.toContain(">Premium<");
    expect(h).not.toContain("aria-current");
  });

  it("the phone row is a native disclosure that needs no script", () => {
    const h = renderToStaticMarkup(
      <ServicePage showPremium signedIn={false} eyebrow="e" title="T" intro="i">
        x
      </ServicePage>,
    );
    expect(h).toContain("<details");
    expect(h).toContain("min-h-12");
  });

  it("the helper tells a free member from a Premium one", async () => {
    const { serviceViewer } = await import("@/lib/service-viewer");
    state.user = null;
    expect(await serviceViewer()).toEqual({
      signedIn: false,
      showPremium: true,
    });
    state.user = { id: "u1" };
    expect(await serviceViewer()).toEqual({
      signedIn: true,
      showPremium: true,
    });
  });
});
