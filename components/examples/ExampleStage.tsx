"use client";

import { createContext, useContext, useState } from "react";
import { ResumeShot } from "@/components/home/ResumeShot";
import { UseExampleButton } from "@/components/examples/UseExampleButton";
import { TEMPLATE_IDS, isTemplateFree, type TemplateId } from "@/lib/templates";
import { TEMPLATE_META } from "@/lib/template-meta";
import { ATS_BADGE, atsLevel } from "@/lib/template-ats";
import type { ResumeData } from "@/lib/types";

const Ctx = createContext<{ template: string; setTemplate: (t: string) => void } | null>(null);

function useStage() {
  const c = useContext(Ctx);
  if (!c) throw new Error("ExampleStage parts must sit inside ExampleStageProvider");
  return c;
}

/** Holds which template the example is shown in. The page picks the example's own template to start. */
export function ExampleStageProvider({ initial, children }: { initial: string; children: React.ReactNode }) {
  const [template, setTemplate] = useState(initial);
  return <Ctx.Provider value={{ template, setTemplate }}>{children}</Ctx.Provider>;
}

/** Templates in the order shown: ATS-safe one-column first, then the rest. The example's own template leads. */
function orderedTemplates(initial: string): TemplateId[] {
  const rank = (id: TemplateId) => (id === initial ? 0 : atsLevel(id) === "safe" ? 1 : atsLevel(id) === "mostly" ? 2 : 3);
  return [...TEMPLATE_IDS].sort((a, b) => rank(a) - rank(b));
}

export function ExampleShot({ data, initial }: { data: ResumeData; initial: string }) {
  const { template, setTemplate } = useStage();
  const meta = TEMPLATE_META[template as keyof typeof TEMPLATE_META];
  const level = ATS_BADGE[atsLevel(template)];
  return (
    <>
      <ResumeShot template={template} data={data} width="100%" />
      <p className="mt-4 text-sm text-slate text-center" aria-live="polite">
        {meta?.name.replace(/^The /, "") ?? template} template{isTemplateFree(template) ? " (free)" : " (Premium)"} · {level.label} · Example only, made-up person
      </p>
      <div className="mt-5">
        <p className="text-sm font-bold text-slate mb-2 text-center">See this example in another template</p>
        <div role="group" aria-label="Template for this example" className="flex flex-wrap justify-center gap-1.5">
          {orderedTemplates(initial).map((id) => {
            const on = id === template;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={on}
                onClick={() => setTemplate(id)}
                className={`min-h-10 px-3.5 rounded-full border-2 text-sm font-bold ${on ? "bg-ink text-white border-ink" : "bg-white text-ink border-rule hover:border-ink"}`}
              >
                {TEMPLATE_META[id].name.replace(/^The /, "")}
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}

export function ExampleUse({ data }: { data: ResumeData }) {
  const { template } = useStage();
  return <UseExampleButton data={data} template={template} />;
}
