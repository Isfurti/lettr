import { existsSync } from "node:fs";
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next-auth/react", () => ({
  signOut: vi.fn(),
  useSession: () => ({ status: "authenticated" }),
}));

import { SERVICES, memberServiceHref } from "@/lib/services";
import {
  ServicesList,
  showsPremiumTag,
} from "@/components/services/ServicesList";
import { ServicesNavItem } from "@/components/services/ServicesNavItem";
import { MemberMenu } from "@/components/profile/MemberMenu";
import { MemberTopBar } from "@/components/profile/MemberTopBar";
import { PLAN_LIMITS } from "@/lib/limits";

const link = "block";

describe("the services list", () => {
  it("no longer offers the LinkedIn optimizer or the Naukri profile review", () => {
    const labels = SERVICES.map((s) => s.label);
    expect(labels).not.toContain("LinkedIn optimizer");
    expect(labels).not.toContain("Naukri profile review");
    expect(labels).toEqual([
      "Resume builder",
      "ATS resume checker",
      "AI resume help",
      "Cover letters",
      "Interview practice",
      "Resignation letters",
      "Job tracker",
    ]);
  });

  it("marks exactly the Premium services: the builder and the tracker stay free", () => {
    const premium = SERVICES.filter((s) => s.premium).map((s) => s.label);
    // The checker is not tagged: its score and 3 keywords are free, only the AI analyst is Premium.
    expect(premium).toEqual([
      "AI resume help",
      "Cover letters",
      "Interview practice",
      "Resignation letters",
    ]);
    // The same facts as the limits the app enforces.
    expect(PLAN_LIMITS.free.tailor).toBe(0);
    expect(PLAN_LIMITS.free.coverLetters).toBe(0);
    expect(PLAN_LIMITS.free.interviewSets).toBe(0);
    expect(PLAN_LIMITS.free.resignationLetterBuilder).toBe(false);
  });

  it("sends a member to the real feature, never to a visitor's sales page", () => {
    const hrefs = Object.fromEntries(
      SERVICES.map((s) => [s.label, memberServiceHref(s)]),
    );
    expect(hrefs).toEqual({
      "Resume builder": "/builder/new",
      "ATS resume checker": "/builder/new?tab=match",
      "AI resume help": "/builder/new?tab=tailor",
      "Cover letters": "/builder/new?tab=cover-letter",
      "Interview practice": "/dashboard/interview",
      "Resignation letters": "/builder/new?tab=resignation-letter",
      "Job tracker": "/dashboard/applications",
    });
    for (const h of Object.values(hrefs)) {
      const path = h.split("?")[0];
      expect(existsSync(`app${path}/page.tsx`), path).toBe(true);
    }
  });

  it("every tab link is one the builder opens", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("app/builder/[id]/page.tsx", "utf8");
    const tabs = src.match(/const TABS = \[(.*?)\]/)![1];
    for (const s of SERVICES.filter((x) => x.tab))
      expect(tabs).toContain(`"${s.tab}"`);
  });
});

describe("ServicesList", () => {
  it("shows a Premium tag, as text, on the AI services only for a free member", () => {
    const free = renderToStaticMarkup(
      <ServicesList showPremium linkClassName={link} />,
    );
    expect(free.match(/>Premium</g)).toHaveLength(4);
    expect(free).toContain("Rewrites, fixer, tailoring and agent");
    const paid = renderToStaticMarkup(
      <ServicesList showPremium={false} linkClassName={link} />,
    );
    expect(paid).not.toContain(">Premium<");
  });

  it("the compact list leaves out the notes", () => {
    const h = renderToStaticMarkup(
      <ServicesList compact showPremium={false} linkClassName={link} />,
    );
    expect(h).toContain("Cover letters");
    expect(h).not.toContain("AI-written, with designs");
  });
});

describe("ServicesNavItem", () => {
  it("starts closed: a button that says so, with no list in the page", () => {
    const h = renderToStaticMarkup(
      <ServicesNavItem className="x" showPremium>
        Services
      </ServicesNavItem>,
    );
    expect(h).toContain('aria-expanded="false"');
    expect(h).toContain('type="button"');
    expect(h).not.toContain("services-menu");
    expect(h).not.toContain("Cover letters");
  });
});

describe("the Premium tag rule", () => {
  it("is shown only when the plan is known and not Premium", () => {
    expect(showsPremiumTag("free")).toBe(true);
    expect(showsPremiumTag("pro")).toBe(false);
    expect(showsPremiumTag(undefined)).toBe(false);
  });
});

describe("the Services menus in the member pages", () => {
  it("the top bar carries the Services button with or without the member's details", () => {
    const free = {
      name: "Asha",
      headline: "",
      plan: "free",
      proUntil: null,
      isAdmin: false,
    };
    expect(renderToStaticMarkup(<MemberTopBar me={free} />)).toContain(
      "Services",
    );
    expect(renderToStaticMarkup(<MemberTopBar />)).toContain("Services");
  });

  it("the left menu has Services directly under Dashboard, collapsed", () => {
    const h = renderToStaticMarkup(<MemberMenu isAdmin={false} plan="free" />);
    const dash = h.indexOf(">Dashboard<");
    const services = h.indexOf(">Services<");
    const apps = h.indexOf(">Applications<");
    expect(dash).toBeGreaterThan(-1);
    expect(services).toBeGreaterThan(dash);
    expect(services).toBeLessThan(apps);
    expect(h).toContain('aria-expanded="false"');
    // Closed: no aria-controls pointing at a list that is not there.
    expect(h).not.toContain("aria-controls");
    expect(h).not.toContain("Cover letters");
  });
});
