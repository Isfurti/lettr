"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ResumeData } from "@/lib/types";
import type { Allowance } from "@/lib/free-usage";
import type { UsagePeriod } from "@/lib/limits";
import { TailorPanel } from "@/components/builder/TailorPanel";

type Choice = { id: string; title: string; data: ResumeData };

/**
 * Tailor one of the member's resumes to a job. It is the same tailoring as in the builder: only the summary,
 * the order of skills and the wording of bullets can change, and a skill the resume lacks is only listed as a
 * gap. The copy is saved as a new version, then attached to this job's tracker entry.
 */
export function JobTailor({
  slug,
  title,
  company,
  jobPost: initialPost,
  resumes,
  isPro,
  allowance,
  period,
}: {
  slug: string;
  title: string;
  company: string;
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
    <div className="space-y-6">
      <div>
        <p className="text-sm font-extrabold uppercase tracking-[0.12em] text-brand-blue">Tailor my resume</p>
        <h1 className="mt-2 font-brand font-extrabold text-[28px] sm:text-[34px] leading-[1.1] tracking-tight">{title}</h1>
        <p className="mt-1 text-lg text-slate">{company}</p>
        <Link href={`/jobs/${slug}`} className="mt-2 inline-block text-sm font-bold text-brand-blue underline">
          Back to the job
        </Link>
      </div>

      {resumes.length > 1 && (
        <label className="block">
          <span className="text-sm font-bold">Resume to tailor</span>
          <select value={resumeId} onChange={(e) => setResumeId(e.target.value)} className="mt-1 block w-full rounded-xl border border-rule bg-white px-3 min-h-11 text-sm">
            {resumes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
        </label>
      )}

      {/* Keyed by resume, so a different resume never shows suggestions made for another one. */}
      <TailorPanel
        key={chosen.id}
        data={chosen.data}
        resumeId={chosen.id}
        jobPost={jobPost}
        setJobPost={setJobPost}
        isPro={isPro}
        allowance={allowance}
        period={period}
        onSaved={attach}
      />
      {linkError && (
        <p role="alert" className="text-sm text-red-700">
          {linkError}
        </p>
      )}
    </div>
  );
}
