import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { ResumePreview } from "@/components/ResumeEditor";
import { SAMPLE_RESUME } from "@/lib/sample-resume";
import { TEMPLATE_IDS } from "@/lib/templates";
import { ACCENT_COLORS, accentCompanyOn, contrastOnWhite, readableAccent, skillChipsOn } from "@/lib/customization";
import type { ResumeData } from "@/lib/types";

const withC = (c: NonNullable<ResumeData["customization"]>): ResumeData => ({ ...SAMPLE_RESUME, customization: { ...SAMPLE_RESUME.customization, ...c } });
const html = (r: ResumeData, t: string) => renderToStaticMarkup(<ResumePreview data={r} template={t} />);

describe("accent on company names", () => {
  it("is on unless switched off", () => {
    expect(accentCompanyOn(undefined)).toBe(true);
    expect(accentCompanyOn({})).toBe(true);
    expect(accentCompanyOn({ accentCompany: false })).toBe(false);
  });
  it("every palette colour, and any light custom colour, ends up readable on white", () => {
    for (const c of ACCENT_COLORS) expect(contrastOnWhite(readableAccent(c.hex))).toBeGreaterThanOrEqual(4.5);
    expect(contrastOnWhite(readableAccent("#ffd54f"))).toBeGreaterThanOrEqual(4.5);
  });
  it("is used by the previews, and off means the template's own colour", () => {
    const withAccent = TEMPLATE_IDS.filter((t) => html(SAMPLE_RESUME, t).includes("var(--company)"));
    // Every template with a visible company line uses it (sidebar/split-only layouts included).
    expect(withAccent.length).toBeGreaterThanOrEqual(12);
    for (const t of TEMPLATE_IDS) expect(html(withC({ accentCompany: false }), t)).not.toContain("text-[var(--company)]");
  });
});

describe("skills as chips", () => {
  it("follows the template unless chosen", () => {
    expect(skillChipsOn({}, "modern")).toBe(true);
    expect(skillChipsOn({}, "classic")).toBe(false);
    expect(skillChipsOn({ skillChips: true }, "classic")).toBe(true);
    expect(skillChipsOn({ skillChips: false }, "modern")).toBe(false);
  });
  it("grouped skills always stay as lines", () => {
    expect(skillChipsOn({ skillChips: true }, "modern", true)).toBe(false);
  });
  it("switches the preview both ways", () => {
    expect(html(withC({ skillChips: true }), "classic")).toContain("Go-to-market</span>");
    expect(html(withC({ skillChips: false }), "modern")).not.toContain("Go-to-market</span>");
    expect(html(withC({ skillChips: false }), "modern")).toContain("Go-to-market");
  });
});
