import { describe, it, expect, vi } from "vitest";
import Link from "next/link";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({
  usePathname: () => "/templates",
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: null, status: "unauthenticated" }),
  signIn: () => {},
}));

import { TemplatesGrid } from "@/components/TemplatesGrid";
import { SiteHeader } from "@/components/SiteHeader";
import { OwnCardPanel } from "@/components/profile/OwnCardPanel";
import { TEMPLATE_IDS } from "@/lib/templates";
import { TEMPLATE_META } from "@/lib/template-meta";

const templates = TEMPLATE_IDS.slice(0, 4).map((id) => ({ id, ...TEMPLATE_META[id], free: true }));
const base = { templates, initialSample: "in" as const, canUseAll: false, isLoggedIn: false };

describe("Templates page: options on the left", () => {
  const html = renderToStaticMarkup(<TemplatesGrid {...base} railTop={<nav aria-label="Browse templates by type"><Link href="/templates/ats-friendly">ATS-friendly</Link></nav>} />);

  it("puts every option in one left column before the template cards", () => {
    const aside = html.indexOf('<aside aria-label="Template options"');
    expect(aside).toBeGreaterThan(-1);
    const asideEnd = html.indexOf("</aside>");
    const rail = html.slice(aside, asideEnd);
    for (const text of ["ATS-friendly", "Help me pick a template", "Preview as a resume for", "Any layout", "One column", "Two column", "Any style", "Traditional", "Modern", "Creative", "Free only", "Photo-ready"]) {
      expect(rail).toContain(text);
    }
    expect(html.indexOf('id="tpl-', asideEnd)).toBeGreaterThan(asideEnd);
    expect(html.slice(0, aside)).not.toContain('id="tpl-');
  });

  it("is a two-column layout from the lg width, and one column (options above the cards) below it", () => {
    expect(html).toContain("lg:grid-cols-[248px_minmax(0,1fr)]");
  });

  it("collapses the options behind a Filters button on a phone, and the button says what it does", () => {
    expect(html).toContain('aria-controls="template-options"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Filters and preview");
    expect(html).toMatch(/id="template-options" class="hidden lg:flex/);
  });

  it("renders the railTop slot (the browse-by-type links) outside the collapsible part, so they stay visible on a phone", () => {
    const aside = html.indexOf('<aside aria-label="Template options"');
    expect(html.indexOf("/templates/ats-friendly", aside)).toBeLessThan(html.indexOf('id="template-options"'));
  });

  it("no longer has the old horizontal pill row", () => {
    expect(html).not.toContain("inline-flex flex-wrap gap-1 p-1 bg-white border border-rule rounded-full");
  });

  it("category pages keep the old white pill country switch", () => {
    const cat = renderToStaticMarkup(<TemplatesGrid {...base} hideFilters />);
    expect(cat).toContain("inline-flex gap-1 p-1 bg-white border border-rule rounded-full");
    expect(cat).not.toContain("grid-cols-3 gap-1 p-1 bg-sand");
  });

  it("keeps the rail fixed only on tall screens, so it never needs its own scrollbar on a short laptop", () => {
    expect(html).toContain("lg:[@media(min-height:900px)]:sticky");
    expect(html).not.toMatch(/(^|[\s"])lg:sticky/);
  });

  it("category pages keep the plain layout: no options column, country switch above the cards", () => {
    const cat = renderToStaticMarkup(<TemplatesGrid {...base} hideFilters />);
    expect(cat).not.toContain("<aside");
    expect(cat).not.toContain("Any layout");
    expect(cat).toContain("Preview as a resume for:");
    expect(cat).toContain('role="radiogroup"');
  });
});

describe("Templates page: profile card above the options", () => {
  const profile = <aside aria-label="Your job search"><p>Priya Sharma</p></aside>;
  const html = renderToStaticMarkup(<TemplatesGrid {...base} railProfile={profile} railTop={<nav aria-label="Browse templates by type" />} />);
  it("puts the profile card above the template options, in the same left column", () => {
    const card = html.indexOf('aria-label="Your job search"');
    const options = html.indexOf('<aside aria-label="Template options"');
    expect(card).toBeGreaterThan(-1);
    expect(card).toBeLessThan(options);
    expect(html.indexOf('id="tpl-')).toBeGreaterThan(options);
  });
  it("is left out on a phone, like the member layout", () => {
    expect(html).toMatch(/<div class="hidden lg:block"><aside aria-label="Your job search">/);
  });
  it("is left out for a visitor", () => {
    const out = renderToStaticMarkup(<TemplatesGrid {...base} />);
    expect(out).not.toContain("Your job search");
  });
});

describe("Templates page: heading to the right, left column from the very top", () => {
  const html = renderToStaticMarkup(<TemplatesGrid {...base} intro={<h1>Look the part</h1>} railProfile={<aside aria-label="Your job search" />} railTop={<nav aria-label="Browse templates by type" />} />);
  it("on a phone the heading comes first (DOM order), then the options, then the cards", () => {
    const h = html.indexOf("<h1>Look the part</h1>");
    const card = html.indexOf('aria-label="Your job search"');
    const opts = html.indexOf('<aside aria-label="Template options"');
    const first = html.indexOf('id="tpl-');
    expect(h).toBeGreaterThan(-1);
    expect(h).toBeLessThan(card);
    expect(card).toBeLessThan(opts);
    expect(opts).toBeLessThan(first);
  });
  it("on a wide screen the heading and cards sit in the right column and the left column spans both rows", () => {
    expect(html).toContain("lg:col-start-2 lg:row-start-1");
    expect(html).toContain("lg:col-start-2 lg:row-start-2");
    expect(html).toContain("lg:col-start-1 lg:row-start-1 lg:row-span-2");
  });
});

describe("SiteHeader", () => {
  it("shows the member bar to a signed-in member, the same one as the tracker", () => {
    const html = renderToStaticMarkup(<SiteHeader signedIn />);
    expect(html).toContain('name="q"');
    for (const href of ["/home", "/jobs", "/dashboard/applications", "/dashboard/profile"]) expect(html).toContain(`href="${href}"`);
    // The member bar has its own Services button (a button, not the public menu), and none of the public header's sign-up buttons.
    expect(html).not.toContain("Start free");
    expect(html).not.toContain("Templates</button>");
  });
  it("shows the public header to a visitor", () => {
    const html = renderToStaticMarkup(<SiteHeader signedIn={false} />);
    // The designed visitor header: wordmark, Guides, Premium, Sign in and Join free. No logo square, no dropdown menus.
    expect(html).toContain('aria-label="Lettr, go to Home"');
    for (const [href, label] of [["/guides", "Guides"], ["/pricing", "Premium"], ["/login", "Sign in"], ["/signup", "Join free"]]) {
      expect(html).toMatch(new RegExp(`href="${href}"[^>]*>${label}</a>`));
    }
    expect(html).not.toContain("Start free");
    expect(html).not.toContain("Templates</button>");
  });
});

describe("Templates pages use SiteHeader and leave room for the phone bar under the footer", () => {
  for (const f of ["app/templates/page.tsx", "app/templates/[category]/page.tsx"]) {
    it(f, () => {
      const src = readFileSync(f, "utf8");
      expect(src).toContain("<SiteHeader signedIn={Boolean(session?.user)} />");
      expect(src).not.toContain("PublicNav");
      expect(src).toContain('"bg-ink pb-24 sm:pb-0"');
    });
  }
});

describe("OwnCardPanel is one click target", () => {
  const me = { name: "Priya Sharma", headline: "Data analyst", plan: "free", proUntil: null, counts: { suggested: 3, saved: 2, applied: 1, interview: 0 } } as never;
  const html = renderToStaticMarkup(<OwnCardPanel me={me} />);
  it("links the whole card to the profile with exactly one link, stretched over the card", () => {
    expect([...html.matchAll(/<a /g)]).toHaveLength(1);
    expect(html).toContain('href="/dashboard/profile"');
    expect(html).toContain("after:absolute after:inset-0");
    expect(html).toMatch(/<aside[^>]*class="relative /);
  });
});
