"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ResumeData } from "@/lib/types";
import { marketOf } from "@/lib/market";
import { applyTailorChanges, MIN_JOB_POST_CHARS, type TailorChange } from "@/lib/tailor";
import type { Allowance } from "@/lib/free-usage";

export type Proposal = {
  gaps: string[];
  matched: string[];
  skillOrder: string[] | null;
  skillNote: string | null;
  summaryOptions: string[];
  bullets: { id: string; i: number; before: string; options: string[] }[];
  noSafeRewrite: { id: string; i: number }[];
};

export type TailorError = { text: string; upgrade: boolean };

/**
 * The tailoring flow, with no layout of its own: ask for a proposal, keep the picks, apply them to a copy and save that copy as
 * a NEW version. Nothing here touches the open resume, so autosave can never write the picks into the original.
 * The builder's side panel and the job's Tailor page both use it.
 */
export function useTailor({
  data,
  resumeId,
  jobPost,
  allowance,
  onSaved,
}: {
  data: ResumeData;
  resumeId: string;
  jobPost: string;
  allowance?: Allowance;
  /** When given, called with the saved version instead of opening it in the builder. */
  onSaved?: (version: { id: string; versionName: string }) => Promise<void> | void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TailorError | null>(null);
  /** A failed save is shown next to the Save button, apart from the errors of asking for suggestions. */
  const [saveError, setSaveError] = useState<TailorError | null>(null);
  const [saved, setSaved] = useState(false);
  /** Counts the proposals received, so per-card state (Skipped, the wording shown) starts fresh with each. */
  const [round, setRound] = useState(0);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [base, setBase] = useState<ResumeData | null>(null); // the resume the proposal was made from
  const [summaryPick, setSummaryPick] = useState<number | null>(null);
  const [bulletPick, setBulletPick] = useState<Record<string, number | null>>({});
  const [skillsPick, setSkillsPick] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [used, setUsed] = useState(0);

  const left = allowance && Number.isFinite(allowance.limit) ? Math.max(0, allowance.limit - allowance.used - used) : null;
  const tooShort = jobPost.trim().length < MIN_JOB_POST_CHARS;

  async function run() {
    setBusy(true);
    setError(null);
    // The suggestions on screen stay until new ones arrive, so a failed try never loses what was accepted.
    try {
      const res = await fetch("/api/ai/tailor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resume: data, jobPost, market: marketOf(data.customization) ?? undefined }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return setError({ text: json.error ?? "Something went wrong. Try again.", upgrade: !!json.upgradeRequired });
      setProposal(json);
      setBase(data);
      setSummaryPick(null);
      setBulletPick({});
      setSkillsPick(false);
      setUsed((u) => u + 1);
      setRound((r) => r + 1);
      setSaved(false);
    } catch {
      setError({ text: "Couldn't reach Lettr. Check your connection and try again.", upgrade: false });
    } finally {
      setBusy(false);
    }
  }

  function chosenChanges(): TailorChange[] {
    if (!proposal || !base) return [];
    const out: TailorChange[] = [];
    if (skillsPick && proposal.skillOrder) out.push({ kind: "skills", before: base.skills, after: proposal.skillOrder });
    if (summaryPick !== null) out.push({ kind: "summary", before: base.summary, after: proposal.summaryOptions[summaryPick] });
    for (const b of proposal.bullets) {
      const pick = bulletPick[`${b.id}:${b.i}`];
      if (pick !== null && pick !== undefined) out.push({ kind: "bullet", id: b.id, i: b.i, before: b.before, after: b.options[pick] });
    }
    return out;
  }

  async function save() {
    if (!base) return;
    const changes = chosenChanges();
    const tailored = applyTailorChanges(base, changes);
    if (!tailored) return setSaveError({ text: "Your resume changed since this was made. Tailor again to get fresh suggestions.", upgrade: false });
    setSaving(true);
    setSaveError(null);
    try {
      const res = await fetch(`/api/resumes/${resumeId}/versions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() || "Tailored", data: tailored }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return setSaveError({ text: json.error ?? "Couldn't save the version.", upgrade: !!json.upgradeRequired });
      setSaved(true);
      if (onSaved) await onSaved({ id: json.id, versionName: json.versionName });
      else router.push(`/builder/${json.id}`);
    } catch {
      setSaveError({ text: "Couldn't reach Lettr. Try again.", upgrade: false });
    } finally {
      setSaving(false);
    }
  }

  const changes = chosenChanges();
  /** The resume with the accepted changes applied (the original when there are none, or when it changed since the proposal). */
  const preview: ResumeData = base && changes.length ? (applyTailorChanges(base, changes) ?? base) : (base ?? data);

  return {
    busy, error, setError, saveError, saved, round, proposal, summaryPick, setSummaryPick, bulletPick, setBulletPick, skillsPick, setSkillsPick,
    name, setName, saving, left, tooShort, run, save, changeCount: changes.length, preview,
  };
}
