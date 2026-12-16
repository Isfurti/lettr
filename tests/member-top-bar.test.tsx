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
    expect(labels).toEqual(["Home", "Jobs", "Tracker", "Me"]);
    expect(html).not.toContain("Network");
  });
  it("sends the search box to the jobs search with the q parameter", () => {
    expect(html).toContain('action="/jobs"');
    expect(html).toContain('name="q"');
  });
  it("links each item to a page that exists", () => {
    for (const href of [
      "/dashboard",
      "/jobs",
      "/dashboard/applications",
      "/dashboard/profile",
    ]) {
      expect(html).toContain(`href="${href}"`);
      expect(existsSync(`app${href}/page.tsx`)).toBe(true);
    }
  });
});
