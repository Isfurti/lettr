"use client";

import { useEffect, useMemo, useState } from "react";
import { UseTemplateButton } from "@/components/UseTemplateButton";
import { TemplatePicker } from "@/components/templates/TemplatePicker";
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

const ROW = "w-full min-h-10 px-3 rounded-lg text-left text-sm font-bold flex items-center justify-between gap-2";

/** One choice at a time, as a vertical list for the left rail. */
function RailChoice<T extends string>({ label, value, onChange, items }: { label: string; value: T; onChange: (v: T) => void; items: { id: T; label: string }[] }) {
  return (
    <div role="group" aria-label={label}>
      <p aria-hidden="true" className="text-xs font-extrabold uppercase tracking-[0.1em] text-slate mb-2">{label}</p>
      <div className="flex flex-col gap-1">
        {items.map((i) => {
          const on = i.id === value;
          return (
            <button key={i.id} type="button" aria-pressed={on} onClick={() => onChange(i.id)} className={`${ROW} ${on ? "bg-ink text-white" : "text-ink hover:bg-sand"}`}>
              {i.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function RailToggle({ label, on, onChange }: { label: string; on: boolean; onChange: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onChange} className={`${ROW} ${on ? "bg-ink text-white" : "text-ink hover:bg-sand"}`}>
      {label}
    </button>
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
  railTop,
  railProfile,
  intro,
}: {
  /** Category pages already are a filter, so they hide the filters and keep the plain layout. */
  hideFilters?: boolean;
  /** Shown at the top of the left options column (the "browse by type" links). */
  railTop?: React.ReactNode;
  /** The signed-in member's profile card, shown above the options from the lg width up (like the member layout, it is left out on a phone). */
  railProfile?: React.ReactNode;
  /** The page heading. In the two-column layout it sits to the right of the left column, so the left column starts at the very top. Phones: it comes first. */
  intro?: React.ReactNode;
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
  const [railOpen, setRailOpen] = useState(false);
  const shown = useMemo(() => filterTemplates(templates, { layout, style, freeOnly, photoReady: photoOnly }), [templates, layout, style, freeOnly, photoOnly]);

  // Show a card: clear any filter that hides it, then scroll to it. Used by the picker's "See it" and by #tpl- links.
  const reveal = (id: string) => {
    if (!shown.some((t) => t.id === id)) {
      setLayout("all");
      setStyle("all");
      setFreeOnly(false);
      setPhotoOnly(false);
    }
    setTimeout(() => document.getElementById(`tpl-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  // A link like #tpl-minimal must never land on a card the filters hide.
  useEffect(() => {
    const onHash = () => {
      const id = window.location.hash.replace(/^#tpl-/, "");
      if (id && window.location.hash.startsWith("#tpl-") && !shown.some((t) => t.id === id)) reveal(id);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  const countrySwitch = (
    <div role="radiogroup" aria-label="Sample resume country" className={hideFilters ? "inline-flex gap-1 p-1 bg-white border border-rule rounded-full" : "grid grid-cols-3 gap-1 p-1 bg-sand rounded-xl"}>
      {TEMPLATE_SAMPLES.map((s) => {
        const active = s.id === sampleId;
        return (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => setSampleId(s.id)}
            className={hideFilters ? `min-h-10 px-4 rounded-full text-sm font-bold ${active ? "bg-ink text-white" : "text-ink hover:bg-sand"}` : `min-h-10 px-2 rounded-lg text-sm font-bold ${active ? "bg-ink text-white" : "text-ink hover:bg-white"}`}
          >
            {s.label}
          </button>
        );
      })}
    </div>
  );

  const cards = (
      <div className={`grid grid-cols-1 min-[520px]:grid-cols-2 gap-x-6 gap-y-10 ${hideFilters ? "lg:grid-cols-3 xl:grid-cols-4" : "xl:grid-cols-3"}`}>
        {shown.map((t) => (
          <div key={t.id} id={`tpl-${t.id}`} className="flex flex-col scroll-mt-24">
            <div className="lift relative bg-white rounded-2xl border border-rule p-3">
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
  );

  // Category pages: no filters, so no rail. Just the country switch above the cards.
  if (hideFilters) {
    return (
      <>
        <div className="flex flex-wrap items-center gap-3 mb-10">
          <span className="text-sm font-bold text-slate">Preview as a resume for:</span>
          {countrySwitch}
        </div>
        {cards}
      </>
    );
  }

  return (
    <div className="lg:grid lg:grid-cols-[248px_minmax(0,1fr)] lg:gap-x-8">
      {intro && <div className="min-w-0 lg:col-start-2 lg:row-start-1">{intro}</div>}
      <div className="mb-8 lg:mb-0 flex flex-col gap-3 lg:col-start-1 lg:row-start-1 lg:row-span-2">
      {railProfile && <div className="hidden lg:block">{railProfile}</div>}
      <aside
        aria-label="Template options"
        className="lg:[@media(min-height:900px)]:sticky lg:[@media(min-height:900px)]:top-4 lg:[@media(min-height:900px)]:max-h-[calc(100vh-2rem)] lg:[@media(min-height:900px)]:overflow-y-auto lg:bg-white lg:border lg:border-rule lg:rounded-2xl lg:p-4"
      >
        {railTop}
        <button
          type="button"
          aria-expanded={railOpen}
          aria-controls="template-options"
          onClick={() => setRailOpen((o) => !o)}
          className="lg:hidden mt-4 inline-flex items-center justify-center min-h-11 px-5 rounded-full bg-white border border-ink font-bold text-sm"
        >
          {railOpen ? "Hide filters" : "Filters and preview"}
        </button>
        <div id="template-options" className={`${railOpen ? "flex" : "hidden"} lg:flex flex-col gap-4 mt-4 lg:mt-3 lg:pt-4 lg:border-t lg:border-rule`}>
          <TemplatePicker
            names={Object.fromEntries(templates.map((t) => [t.id, t.name]))}
            free={Object.fromEntries(templates.map((t) => [t.id, t.free]))}
            onPick={reveal}
          />
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.1em] text-slate mb-2">Preview as a resume for</p>
            {countrySwitch}
          </div>
          <RailChoice label="Layout" value={layout} onChange={setLayout} items={LAYOUTS} />
          <RailChoice label="Style" value={style} onChange={setStyle} items={STYLES} />
          <div role="group" aria-label="More filters" className="flex flex-col gap-1">
            <RailToggle label="Free only" on={freeOnly} onChange={() => setFreeOnly((v) => !v)} />
            <RailToggle label="Photo-ready" on={photoOnly} onChange={() => setPhotoOnly((v) => !v)} />
          </div>
        </div>
      </aside>
      </div>
      <div className={`min-w-0 lg:col-start-2 ${intro ? "lg:row-start-2" : "lg:row-start-1"}`}>
        <p className="text-sm text-slate mb-4 min-h-5" aria-live="polite">
          {shown.length === templates.length ? "" : shown.length === 0 ? "No template fits all of those. Try removing one." : `Showing ${shown.length} of ${templates.length} templates.`}
        </p>
        {cards}
      </div>
    </div>
  );
}
