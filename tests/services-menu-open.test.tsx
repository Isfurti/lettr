import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// There is no browser here, so every useState starts open: this renders what a member sees after clicking Services.
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (init: unknown) => [
      typeof init === "boolean" ? true : init,
      () => {},
    ],
  };
});
vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));

import { ServicesNavItem } from "@/components/services/ServicesNavItem";
import { MemberMenu } from "@/components/profile/MemberMenu";
import { MeMenuList } from "@/components/profile/MeNavItem";

describe("Services opened", () => {
  it("the top bar list is a labelled nav of real links, with the tag for a free member", () => {
    const h = renderToStaticMarkup(
      <ServicesNavItem className="x" showPremium>
        Services
      </ServicesNavItem>,
    );
    expect(h).toContain('aria-expanded="true"');
    expect(h).toContain('aria-controls="services-menu"');
    expect(h).toContain('id="services-menu"');
    expect(h).toContain('aria-label="Services"');
    expect(h.match(/<a /g)).toHaveLength(7);
    expect(h.match(/>Premium</g)).toHaveLength(4);
    expect(h).toContain('href="/builder/new?tab=cover-letter"');
    expect(h).toContain('href="/dashboard/interview"');
    expect(h).not.toContain("LinkedIn");
    // 44px rows.
    expect(h).toContain("min-h-11");
  });

  it("a Premium member sees no tags", () => {
    const h = renderToStaticMarkup(
      <ServicesNavItem className="x" showPremium={false}>
        Services
      </ServicesNavItem>,
    );
    expect(h).not.toContain(">Premium<");
  });

  it("the left menu list opens under Services with the same seven links", () => {
    const free = renderToStaticMarkup(
      <MemberMenu isAdmin={false} plan="free" />,
    );
    expect(free).toMatch(/aria-controls="[^"]+"/);
    expect(free).toContain('href="/builder/new?tab=tailor"');
    expect(free.match(/>Premium</g)).toHaveLength(4);
    const paid = renderToStaticMarkup(
      <MemberMenu isAdmin={false} plan="pro" />,
    );
    expect(paid).toMatch(/aria-controls="[^"]+"/);
    expect(paid).not.toContain(">Premium<");
  });
});

describe("Policies opened", () => {
  it("lists the four policy pages as real links", () => {
    const h = renderToStaticMarkup(<MeMenuList />);
    expect(h).toContain('aria-expanded="true"');
    for (const href of ["/privacy", "/terms", "/refund-policy", "/delivery-policy"]) {
      expect(h).toContain(`href="${href}"`);
    }
    expect(h).toContain("Privacy policy");
    expect(h).toContain("Delivery policy");
  });
});
