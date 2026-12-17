"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ResumeData } from "@/lib/types";
import type { Allowance } from "@/lib/free-usage";
import type { UsagePeriod } from "@/lib/limits";
import { TailorWorkbench } from "@/components/jobs/TailorWorkbench";

type Choice = { id: string; title: string; template: string; data: ResumeData };

/**
 * Tailor one of the member's resumes to a job. It is the same tailoring as in the builder: only the summary,
 * the order of skills and the wording of bullets can change, and a skill the resume lacks is only listed as a
 * gap. The copy is saved as a new version, then attached to this job's tracker entry.
 */
export function JobTailor({
  slug,
  title,
  company,
  place,
  jobPost: initialPost,
  resumes,
  isPro,
  allowance,
  period,
}: {
  slug: string;
  title: string;
  company: string;
  place: string | null;
  jobPost: string;
  resumes: Choice[];
  isPro: boolean;
  allowance?: Allowance;
  period?: UsagePeriod;
}) {
  const router = useRouter();
  const [resumeId, setResumeId] = useState(resumes[0].id);
  const [jobPost, setJobPost] = useState(initialPost);
  const [linkError, setLinkError] = useState<string | null>(null);
  const chosen = resumes.find((r) => r.id === resumeId) ?? resumes[0];

  async function attach(version: { id: string }) {
    setLinkError(null);
    const res = await fetch(`/api/jobs/${encodeURIComponent(slug)}/tailor`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resumeId: version.id }),
    });
    if (!res.ok) {
      // The tailored copy is saved either way; only the tracker link failed.
      const body = await res.json().catch(() => ({}));
      setLinkError(`Your tailored version is saved, but it could not be added to your tracker: ${body.error ?? "try again from the job page."}`);
      return;
    }
    router.push("/dashboard/applications");
  }

  return (
    <div className="space-y-4">
      <div>
        <Link href={`/jobs/${slug}`} className="inline-block text-sm font-bold text-brand-blue underline">
          Back to job
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="font-brand font-extrabold text-[26px] sm:text-[30px] leading-tight tracking-tight">Tailor my resume</h1>
          <span className="rounded-full bg-gold px-3 py-1 text-[11px] font-extrabold">Lettr Premium</span>
        </div>
        <p className="mt-1 text-[15px] text-slate">{[title, company, place].filter(Boolean).join(" · ")}</p>
      </div>

      {resumes.length > 1 && (
        <label className="block max-w-sm">
          <span className="text-sm font-bold">Resume to tailor</span>
          <select value={resumeId} onChange={(e) => setResumeId(e.target.value)} className="mt-1 block w-full rounded-full border border-[#c9c2b0] bg-white px-4 min-h-11 text-[13px]">
            {resumes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
        </label>
      )}

      {/* Keyed by resume, so a different resume never shows suggestions made for another one. */}
      <TailorWorkbench
        key={chosen.id}
        data={chosen.data}
        template={chosen.template}
        resumeId={chosen.id}
        jobPost={jobPost}
        setJobPost={setJobPost}
        isPro={isPro}
        allowance={allowance}
        period={period}
        onSaved={attach}
        saveNotice={linkError}
      />
    </div>
  );
}
