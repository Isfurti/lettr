import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";

vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));

import { MeMenuList } from "@/components/profile/MeNavItem";
import { SERVICES } from "@/lib/services";

describe("Me menu: Policies", () => {
  it("shows a Policies row, closed by default, before Sign out", () => {
    const h = renderToStaticMarkup(<MeMenuList />);
    expect(h).toContain("Policies");
    expect(h).toContain('aria-expanded="false"');
    expect(h).not.toContain("aria-controls");
    expect(h).not.toContain('href="/privacy"');
    expect(h.indexOf("Policies")).toBeLessThan(h.indexOf("Sign out"));
    expect(h.indexOf("Support")).toBeLessThan(h.indexOf("Policies"));
    expect(h).toContain("min-h-11");
  });
});

describe("LinkedIn and Naukri are gone from the links", () => {
  it("not in the footer, the sitemap or the dashboard cards", () => {
    expect(readFileSync("components/Footer.tsx", "utf8")).not.toMatch(
      /linkedin-optimizer|naukri-profile-review/,
    );
    expect(readFileSync("app/sitemap.ts", "utf8")).not.toMatch(
      /linkedin-optimizer|naukri-profile-review/,
    );
    expect(readFileSync("app/dashboard/page.tsx", "utf8")).not.toContain(
      'href="/dashboard/linkedin"',
    );
  });
  it("the Services list never named them", () => {
    expect(
      SERVICES.some((s) => /linkedin|naukri/i.test(`${s.label} ${s.href}`)),
    ).toBe(false);
  });
});

describe("wording fixes", () => {
  it("Resume builder note says Word export is Premium", () => {
    const rb = SERVICES.find((s) => s.href === "/builder/new")!;
    expect(rb.note).toContain("Word export is Premium");
    expect(rb.note).not.toMatch(/PDF and Word export/);
  });
  it("Terms: the cancel line follows the plan type", () => {
    const src = readFileSync("app/terms/page.tsx", "utf8");
    const i = src.indexOf('id: "cancel-refunds"');
    const block = src.slice(i, src.indexOf("Payments are not refundable", i));
    expect(block).toContain("RENEWING");
    expect(block).toContain("You can cancel any time from your dashboard");
    expect(block).toContain("Passes don&apos;t renew");
  });
});
