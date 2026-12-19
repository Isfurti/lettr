"use client";

import { useState } from "react";
import { pickTemplates, type Field, type Priority, type Stage } from "@/lib/template-picker";

type Opt<T extends string> = { v: T; label: string };
const STAGES: Opt<Stage>[] = [
  { v: "fresher", label: "Student or fresher" },
  { v: "experienced", label: "1 to 10 years" },
  { v: "senior", label: "Senior or leadership" },
];
const FIELDS: Opt<Field>[] = [
  { v: "tech", label: "Tech or engineering" },
  { v: "business", label: "Business, sales, finance" },
  { v: "creative", label: "Design, marketing, creative" },
  { v: "academic", label: "Academic or research" },
];
const PRIORITIES: Opt<Priority>[] = [
  { v: "safe", label: "Safest for hiring software" },
  { v: "stand-out", label: "Stand out visually" },
];

function Group<T extends string>({ legend, options, value, onChange }: { legend: string; options: Opt<T>[]; value: T | null; onChange: (v: T) => void }) {
  return (
    <fieldset className="min-w-0">
      <legend className="text-sm font-bold text-slate mb-2">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = o.v === value;
          return (
            <button
              key={o.v}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(o.v)}
              className={`min-h-11 px-4 rounded-full border text-sm font-bold transition-colors ${on ? "bg-ink text-white border-ink" : "bg-white text-ink border-[#D9DEEA] hover:border-ink"}`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Three quick questions, then two suggested templates. Links jump to the card in the grid below. */
export function TemplatePicker({ names, free, onPick }: { names: Record<string, string>; free: Record<string, boolean>; /** Called when "See it" is clicked, so the gallery can clear filters that hide the card. The link still works without it. */ onPick?: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [stage, setStage] = useState<Stage | null>(null);
  const [field, setField] = useState<Field | null>(null);
  const [priority, setPriority] = useState<Priority | null>(null);
  const picks = stage && field && priority ? pickTemplates(stage, field, priority) : null;

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="template-picker"
        onClick={() => setOpen((o) => !o)}
        className="w-full inline-flex items-center justify-center min-h-11 px-4 rounded-full bg-white text-ink text-sm font-bold border border-ink"
      >
        {open ? "Hide the picker" : "Help me pick a template"}
      </button>
      {open && (
        <div id="template-picker" className="mt-3 bg-cream border border-rule rounded-2xl p-3 flex flex-col gap-5">
          <Group legend="Where are you in your career?" options={STAGES} value={stage} onChange={setStage} />
          <Group legend="What field?" options={FIELDS} value={field} onChange={setField} />
          <Group legend="What matters most?" options={PRIORITIES} value={priority} onChange={setPriority} />
          <div aria-live="polite" className={picks ? "grid gap-3" : ""}>
            {picks ? (
              picks.map((p) => (
                <div key={p.id} className="bg-sand rounded-2xl p-4 min-w-0">
                  <p className="font-brand font-extrabold text-lg">
                    {names[p.id] ?? p.id}{" "}
                    <span className={`text-xs font-extrabold align-middle px-2 py-0.5 rounded-full ${free[p.id] ? "bg-gold text-ink" : "bg-ink text-gold"}`}>{free[p.id] ? "Free" : "Premium"}</span>
                  </p>
                  <p className="mt-1 text-slate leading-relaxed">{p.reason}</p>
                  <a
                    href={`#tpl-${p.id}`}
                    onClick={onPick ? (e) => { e.preventDefault(); onPick(p.id); } : undefined}
                    className="mt-3 inline-flex items-center min-h-11 font-bold text-brand-blue hover:underline">
                    See it
                  </a>
                </div>
              ))
            ) : (
              <p className="text-sm text-slate">Answer all three and we will suggest two templates.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
