"use client";

import { useEffect, useMemo, useState } from "react";
import { UseTemplateButton } from "@/components/UseTemplateButton";
import { TemplateThumbnail } from "@/components/TemplateThumbnail";
import { TEMPLATE_SAMPLES, type TemplateSampleId } from "@/lib/sample-resume";
import { ATS_BADGE, atsLevel, filterTemplates, photoReady, type LayoutFilter, type StyleFilter } from "@/lib/template-ats";

const LAYOUTS: { id: LayoutFilter; label: string }[] = [
  { id: "all", label: "Any layout" },
  { id: "one", label: "One column" },
  { id: "two", label: "Two column" },
];
const STYLES: { id: StyleFilter; label: string }[] = [
  { id: "all", label: "Any style" },
  { id: "Traditional", label: "Traditional" },
  { id: "Modern", label: "Modern" },
  { id: "Creative", label: "Creative" },
];

function Chips<T extends string>({ label, value, onChange, items }: { label: string; value: T; onChange: (v: T) => void; items: { id: T; label: string }[] }) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-wrap gap-1 p-1 bg-white border-2 border-rule rounded-full">
      {items.map((i) => {
        const on = i.id === value;
        return (
          <button
            key={i.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(i.id)}
            className={`min-h-10 px-4 rounded-full text-sm font-bold ${on ? "bg-ink text-white" : "text-ink hover:bg-sand"}`}
          >
            {i.label}
          </button>
        );
      })}
    </div>
  );
}

type GridTemplate = { id: string; name: string; description: string; tags: string[]; free: boolean };

/** The template gallery, with a switch to preview every template as an India, USA or UK resume. */
export function TemplatesGrid({
  templates,
  initialSample,
  canUseAll,
  isLoggedIn,
  hideFilters = false,
}: {
  /** Category pages already are a filter, so they hide the filter row. */
  hideFilters?: boolean;
  templates: GridTemplate[];
  initialSample: TemplateSampleId;
  canUseAll: boolean;
  isLoggedIn: boolean;
}) {
  const [sampleId, setSampleId] = useState<TemplateSampleId>(initialSample);
  const sample = TEMPLATE_SAMPLES.find((s) => s.id === sampleId) ?? TEMPLATE_SAMPLES[0];
  const [layout, setLayout] = useState<LayoutFilter>("all");
  const [style, setStyle] = useState<StyleFilter>("all");
  const [freeOnly, setFreeOnly] = useState(false);
  const [photoOnly, setPhotoOnly] = useState(false);
  const shown = useMemo(() => filterTemplates(templates, { layout, style, freeOnly, photoReady: photoOnly }), [templates, layout, style, freeOnly, photoOnly]);

  // A link like #tpl-minimal (from the template picker) must never land on a card the filters hide.
  useEffect(() => {
    const onHash = () => {
      const id = window.location.hash.replace(/^#tpl-/, "");
      if (id && window.location.hash.startsWith("#tpl-") && !shown.some((t) => t.id === id)) {
        setLayout("all");
        setStyle("all");
        setFreeOnly(false);
        setPhotoOnly(false);
        setTimeout(() => document.getElementById(`tpl-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
      }
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [shown]);

  return (
    <>
      <div className="flex flex-wrap items-center gap-3 mb-10">
        <span className="text-sm font-bold text-slate">Preview as a resume for:</span>
        <div role="radiogroup" aria-label="Sample resume country" className="inline-flex gap-1 p-1 bg-white border-2 border-rule rounded-full">
          {TEMPLATE_SAMPLES.map((s) => {
            const active = s.id === sampleId;
            return (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setSampleId(s.id)}
                className={`min-h-10 px-4 rounded-full text-sm font-bold ${active ? "bg-ink text-white" : "text-ink hover:bg-sand"}`}
              >
                {s.label}
              </button>
            );
          })}
        </div>
      </div>

      {!hideFilters && (
        <>
      <div className="flex flex-wrap items-center gap-3 mb-4 -mt-4">
        <Chips label="Layout" value={layout} onChange={setLayout} items={LAYOUTS} />
        <Chips label="Style" value={style} onChange={setStyle} items={STYLES} />
        <button
          type="button"
          aria-pressed={freeOnly}
          onClick={() => setFreeOnly((v) => !v)}
          className={`min-h-10 px-4 rounded-full border-2 text-sm font-bold ${freeOnly ? "bg-ink text-white border-ink" : "bg-white text-ink border-rule hover:border-ink"}`}
        >
          Free only
        </button>
        <button
          type="button"
          aria-pressed={photoOnly}
          onClick={() => setPhotoOnly((v) => !v)}
          className={`min-h-10 px-4 rounded-full border-2 text-sm font-bold ${photoOnly ? "bg-ink text-white border-ink" : "bg-white text-ink border-rule hover:border-ink"}`}
        >
          Photo-ready
        </button>
      </div>
      <p className="text-sm text-slate mb-8 min-h-5" aria-live="polite">
        {shown.length === templates.length ? "" : shown.length === 0 ? "No template fits all of those. Try removing one." : `Showing ${shown.length} of ${templates.length} templates.`}
      </p>
        </>
      )}

      <div className="grid grid-cols-1 min-[520px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-6 gap-y-10">
        {shown.map((t) => (
          <div key={t.id} id={`tpl-${t.id}`} className="flex flex-col scroll-mt-24">
            <div className="lift relative bg-white rounded-2xl border border-rule p-3 shadow-[0_10px_24px_rgba(4,22,50,0.08)]">
              <span
                className={`absolute -top-3 left-3 z-10 text-xs font-extrabold px-2.5 py-1 rounded-full ${
                  t.free ? "bg-gold text-ink" : "bg-ink text-gold"
                }`}
              >
                {t.free ? "Free" : "Premium"}
              </span>
              <div className="aspect-[1/1.25] rounded-md overflow-hidden">
                <TemplateThumbnail id={t.id} data={sample.data} renderWidth={560} />
              </div>
            </div>
            <p className="mt-4 font-brand font-extrabold text-xl">{t.name}</p>
            <p className="mt-1 text-slate leading-relaxed flex-1">{t.description}</p>
            <div className="flex flex-wrap gap-1.5 mt-3 mb-4">
              <span
                title={ATS_BADGE[atsLevel(t.id)].note}
                className={`text-xs font-bold px-2.5 py-1 rounded-full ${atsLevel(t.id) === "safe" ? "bg-ink text-gold" : "bg-sand text-ink border border-rule"}`}
              >
                {ATS_BADGE[atsLevel(t.id)].label}
              </span>
              {!photoReady(t.id) && (
                <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-sand text-ink border border-rule">No photo slot</span>
              )}
              {t.tags.filter((tag) => tag !== "ATS-friendly").map((tag) => (
                <span key={tag} className="text-xs font-bold bg-brand-blue-soft text-brand-blue-deep px-2.5 py-1 rounded-full">
                  {tag}
                </span>
              ))}
            </div>
            <UseTemplateButton
              template={t.id}
              label={t.free || canUseAll ? "Use this template" : "Try this template"}
              isLoggedIn={isLoggedIn}
              locked={isLoggedIn && !canUseAll && !t.free}
            />
          </div>
        ))}
      </div>
    </>
  );
}
