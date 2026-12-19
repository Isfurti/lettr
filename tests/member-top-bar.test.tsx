import { existsSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MemberTopBar } from "@/components/profile/MemberTopBar";

describe("MemberTopBar", () => {
  const html = renderToStaticMarkup(<MemberTopBar />);
  it("has the design's items, in order, and no Network item until release 2", () => {
    const labels = [...html.matchAll(/<\/svg>([A-Za-z]+)<\/a>/g)].map(
      (m) => m[1],
    );
    // Services is a button that opens a list, not a page, so it is not one of the links; the order is checked below.
    expect(labels).toEqual(["Home", "Jobs", "Tracker", "Me"]);
    expect(html).not.toContain("Network");
  });
  it("puts Services between Tracker and Me, as a button", () => {
    const order = [
      ...html.matchAll(
        /<\/svg>(Home|Jobs|Tracker|Services|Me)<\/(?:a|button)>/g,
      ),
    ].map((m) => m[1]);
    expect(order).toEqual(["Home", "Jobs", "Tracker", "Services", "Me"]);
    expect(html).toMatch(
      /<button[^>]*aria-expanded="false"[^>]*>(?:<svg.*?<\/svg>)Services<\/button>/,
    );
  });
  it("sends the search box to the jobs search with the q parameter", () => {
    expect(html).toContain('action="/jobs"');
    expect(html).toContain('name="q"');
  });
  it("links each item to a page that exists", () => {
    for (const href of [
      "/home",
      "/jobs",
      "/dashboard/applications",
      "/dashboard/profile",
    ]) {
      expect(html).toContain(`href="${href}"`);
      expect(existsSync(`app${href}/page.tsx`)).toBe(true);
    }
  });
});

describe("MemberTopBar active tab", () => {
  const goldLinks = (active?: "Home" | "Jobs" | "Tracker" | "Me") =>
    [
      ...renderToStaticMarkup(<MemberTopBar active={active} />).matchAll(
        /<a [^>]*(?:^|\s|")sm:text-gold(?:\s|")[^>]*aria-current="page"[^>]*>|<a [^>]*aria-current="page"[^>]*(?:\s|")sm:text-gold(?:\s|")[^>]*>/g,
      ),
    ].length;
  it("marks exactly the tab you are on: a gold pill on a phone, gold text from the tablet width up", () => {
    expect(goldLinks("Home")).toBe(1);
    expect(goldLinks("Tracker")).toBe(1);
    expect(goldLinks(undefined)).toBe(0);
  });
  it("marks the right tab", () => {
    const html = renderToStaticMarkup(<MemberTopBar active="Me" />);
    expect(html).toMatch(/aria-current="page"[^>]*>(?:<svg.*?<\/svg>)Me</);
  });
});
