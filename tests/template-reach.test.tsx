import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { ResumePreview } from "@/components/ResumeEditor";
import { SAMPLE_RESUME } from "@/lib/sample-resume";
import { TEMPLATE_IDS } from "@/lib/templates";
import { photoReady, filterTemplates } from "@/lib/template-ats";

const PHOTO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

describe("photo-ready", () => {
  it("matches what each template really draws", () => {
    const data = { ...SAMPLE_RESUME, customization: { ...SAMPLE_RESUME.customization, showPhoto: true, photoDataUrl: PHOTO } };
    for (const t of TEMPLATE_IDS) {
      const html = renderToStaticMarkup(<ResumePreview data={data} template={t} />);
      expect(html.includes(PHOTO), `${t} photo`).toBe(photoReady(t));
    }
  });
  it("filters the gallery", () => {
    const list = TEMPLATE_IDS.map((id) => ({ id, free: true }));
    const out = filterTemplates(list, { layout: "all", style: "all", freeOnly: false, photoReady: true });
    expect(out.map((t) => t.id)).not.toContain("scholar");
    expect(out).toHaveLength(TEMPLATE_IDS.length - 1);
  });
});

import { TEMPLATE_CATEGORIES, publishedCategories, templatesIn, getCategory } from "@/lib/template-categories";
import { atsLevel, STYLE_OF } from "@/lib/template-ats";
import { isTemplateFree } from "@/lib/templates";
import { ExampleStageProvider, ExampleShot } from "@/components/examples/ExampleStage";
import sitemap from "@/app/sitemap";

describe("template categories", () => {
  it("agree with the gallery's own rules", () => {
    expect(templatesIn(getCategory("ats-friendly")!).every((id) => atsLevel(id) === "safe")).toBe(true);
    expect(templatesIn(getCategory("two-column")!).every((id) => atsLevel(id) === "two-column")).toBe(true);
    expect(templatesIn(getCategory("modern")!).every((id) => STYLE_OF[id] === "Modern")).toBe(true);
    expect(templatesIn(getCategory("free")!).every((id) => isTemplateFree(id))).toBe(true);
    // One-column and two-column split the 20 templates exactly.
    expect(templatesIn(getCategory("one-column")!).length + templatesIn(getCategory("two-column")!).length).toBe(TEMPLATE_IDS.length);
  });
  it("publishes only categories with two or more templates", () => {
    for (const c of publishedCategories()) expect(templatesIn(c).length).toBeGreaterThanOrEqual(2);
    expect(getCategory("nope")).toBeUndefined();
  });
  it("never claims more than the checker does", () => {
    for (const c of TEMPLATE_CATEGORIES) expect(`${c.title} ${c.description} ${c.intro}`).not.toMatch(/ats-tested|guarantee|beats? the ats|100%/i);
  });
  it("puts every published category in the sitemap", () => {
    const urls = sitemap().map((s) => s.url);
    for (const c of publishedCategories()) expect(urls.some((u) => u.endsWith(`/templates/${c.slug}`))).toBe(true);
  });
});

describe("example template switcher", () => {
  it("offers all 20 templates, starting on the example's own and showing its ATS note", () => {
    const html = renderToStaticMarkup(
      <ExampleStageProvider initial="classic">
        <ExampleShot data={SAMPLE_RESUME} initial="classic" />
      </ExampleStageProvider>
    );
    expect((html.match(/aria-pressed=/g) ?? []).length).toBe(TEMPLATE_IDS.length);
    expect((html.match(/aria-pressed="true"/g) ?? []).length).toBe(1);
    expect(html).toContain("ATS-safe");
    expect(html).toContain("Example only, made-up person");
  });
});
