"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { ResumeExample, ExampleCategory } from "@/lib/examples";
import { LazyResumeShot } from "@/components/examples/LazyResumeShot";
import { findExamples } from "@/lib/example-finder";

/** Filterable grid of example resumes. */
export function ExamplesGallery({ examples, categories }: { examples: ResumeExample[]; categories: ExampleCategory[] }) {
  const [cat, setCat] = useState<ExampleCategory | "All">("All");
  const [q, setQ] = useState("");
  // Typed words rank the examples; a category tab still narrows them.
  const found = useMemo(() => findExamples(examples, q), [examples, q]);
  const shown = useMemo(() => {
    const list = found ? found.results.map((x) => x.example) : examples;
    return list.filter((e) => cat === "All" || e.category === cat);
  }, [examples, found, cat]);

  return (
    <div>
      <div className="flex flex-col gap-4 mb-8">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Find an example: BCom fresher Meerut, nurse UK, React developer"
          aria-label="Find an example"
          className="field-input max-w-xl"
        />
        <div role="tablist" aria-label="Category" className="flex flex-wrap gap-2">
          {(["All", ...categories] as const).map((c) => {
            const on = c === cat;
            return (
              <button
                key={c}
                role="tab"
                aria-selected={on}
                onClick={() => setCat(c)}
                className={`min-h-11 px-4 rounded-full border-2 text-sm font-bold transition-colors ${
                  on ? "bg-ink text-white border-ink" : "bg-white text-ink border-[#D9DEEA] hover:border-ink"
                }`}
              >
                {c}
              </button>
            );
          })}
        </div>
      </div>

      <p className="text-sm text-slate mb-6 min-h-5" aria-live="polite">
        {found && shown.length > 0
          ? found.complete
            ? `${shown.length} match${shown.length === 1 ? "" : "es"}, closest first. Every example is a made-up person.`
            : `Nothing matches every word. These are the closest ${shown.length}. Every example is a made-up person.`
          : ""}
      </p>

      {shown.length === 0 ? (
        <p className="bg-white rounded-3xl border border-rule p-8 text-center text-slate">
          No example matches that yet. Try a job title or a degree on its own, or{" "}
          <Link href="/builder/new" className="font-bold text-brand-blue hover:underline">
            start from a blank resume
          </Link>
          .
        </p>
      ) : (
        <div className="grid grid-cols-1 min-[520px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-6 gap-y-10">
          {shown.map((e) => (
            <Link key={e.slug} href={`/examples/${e.slug}`} className="group flex flex-col">
              <div className="lift relative bg-white rounded-2xl border border-rule p-3 shadow-[0_10px_24px_rgba(4,22,50,0.08)]">
                <LazyResumeShot template={e.template} data={e.resume} />
                <span className="absolute -top-3 left-3 bg-gold text-ink text-xs font-extrabold px-2.5 py-1 rounded-full">{e.stage}</span>
              </div>
              <p className="mt-4 font-brand font-extrabold text-lg leading-snug group-hover:text-brand-blue transition-colors">{e.title}</p>
              <p className="text-sm text-slate">{e.category}</p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
