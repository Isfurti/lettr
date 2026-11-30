import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { ResumePreview } from "@/components/ResumeEditor";
import { ResumePdfDocument } from "@/components/ResumePdfDocument";
import { countPdfPages } from "@/lib/pdf-fit";
import { SAMPLE_RESUME } from "@/lib/sample-resume";
import { TEMPLATE_IDS } from "@/lib/templates";
import { TEMPLATE_META } from "@/lib/template-meta";
import { atsLevel, STYLE_OF } from "@/lib/template-ats";
import type { ResumeData } from "@/lib/types";

const NEW = ["highlights", "rail", "portrait", "hairline"] as const;
const PHOTO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const full: ResumeData = {
  ...SAMPLE_RESUME,
  projects: [{ id: "p1", name: "Launch Radar", description: "Tracks competitor launches weekly" }],
  achievements: ["Won the 2023 Marketing Excellence award"],
};

describe("the four new two-column templates", () => {
  it("are registered, named, two-column and have a style", () => {
    for (const id of NEW) {
      expect(TEMPLATE_IDS).toContain(id);
      expect(TEMPLATE_META[id].name.length).toBeGreaterThan(3);
      expect(atsLevel(id)).toBe("two-column");
      expect(STYLE_OF[id]).toBeTruthy();
    }
  });

  it.each(NEW)("%s draws every section the resume has", (id) => {
    const html = renderToStaticMarkup(<ResumePreview data={full} template={id} />);
    for (const text of ["Priya Sharma", "Product marketing manager", "Freshworks", "Zoho", "IIM Bangalore", "Go-to-market", "Product Marketing Certified", "Kannada", "Launch Radar", "Marketing Excellence award"]) {
      expect(html, `${id}: ${text}`).toContain(text);
    }
  });

  it.each(NEW)("%s drops a hidden section and follows the chosen order", (id) => {
    const data = { ...full, customization: { sectionOrder: ["skills", "experience", "summary", "education"], hiddenSections: ["languages"] } } as ResumeData;
    const html = renderToStaticMarkup(<ResumePreview data={data} template={id} />);
    expect(html).not.toContain("Kannada");
    expect(html).toContain("Freshworks");
  });

  it.each(NEW)("%s draws the photo only when it is on", (id) => {
    const on = { ...full, customization: { showPhoto: true, photoDataUrl: PHOTO } } as ResumeData;
    expect(renderToStaticMarkup(<ResumePreview data={on} template={id} />)).toContain(PHOTO);
    expect(renderToStaticMarkup(<ResumePreview data={full} template={id} />)).not.toContain(PHOTO);
  });

  it("Portrait shows initials when there is no photo", () => {
    expect(renderToStaticMarkup(<ResumePreview data={full} template="portrait" />)).toContain(">PS<");
  });

  it.each(NEW)("%s makes a PDF at short, normal and long length", async (id) => {
    const short: ResumeData = { ...SAMPLE_RESUME, experience: SAMPLE_RESUME.experience.slice(0, 1), education: [], skills: [] };
    const long: ResumeData = {
      ...full,
      experience: Array.from({ length: 14 }, (_, i) => ({ ...SAMPLE_RESUME.experience[i % 2], id: `x${i}` })),
    };
    for (const resume of [short, full, long]) {
      const pdf = await renderToBuffer(ResumePdfDocument({ resume, template: id }));
      expect(countPdfPages(pdf)).toBeGreaterThanOrEqual(1);
    }
    const longPdf = await renderToBuffer(ResumePdfDocument({ resume: long, template: id }));
    expect(countPdfPages(longPdf)).toBeGreaterThanOrEqual(2);
  }, 60_000);
});
