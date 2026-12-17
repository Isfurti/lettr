import type { Board, DisplayPolicy, SourceReader } from "./types";
import { arbeitnow } from "./readers/arbeitnow";
import { ashby } from "./readers/ashby";
import { greenhouse } from "./readers/greenhouse";
import { jobicy } from "./readers/jobicy";
import { lever } from "./readers/lever";
import { recruitee } from "./readers/recruitee";
import { remoteok } from "./readers/remoteok";
import { smartrecruiters } from "./readers/smartrecruiters";
import { usajobs, usajobsConfigured } from "./readers/usajobs";
import { workable } from "./readers/workable";

export type Provider = {
  id: string;
  /** Shown on every job: "Source: Greenhouse". */
  label: string;
  /** Where the label links to, when the source requires a credit link. */
  creditUrl?: string;
  /** Aggregators only show an excerpt and send the visitor to the source for the rest. */
  policy: DisplayPolicy;
  read: SourceReader;
  /** False when the source needs a key that is not set; the ingestion route skips it quietly. */
  enabled: () => boolean;
};

const yes = () => true;

export const PROVIDERS: Record<string, Provider> = {
  greenhouse: { id: "greenhouse", label: "Greenhouse", policy: "full", read: greenhouse, enabled: yes },
  lever: { id: "lever", label: "Lever", policy: "full", read: lever, enabled: yes },
  ashby: { id: "ashby", label: "Ashby", policy: "full", read: ashby, enabled: yes },
  smartrecruiters: { id: "smartrecruiters", label: "SmartRecruiters", policy: "full", read: smartrecruiters, enabled: yes },
  workable: { id: "workable", label: "Workable", policy: "full", read: workable, enabled: yes },
  recruitee: { id: "recruitee", label: "Recruitee", policy: "full", read: recruitee, enabled: yes },
  remoteok: { id: "remoteok", label: "Remote OK", creditUrl: "https://remoteok.com", policy: "excerpt", read: remoteok, enabled: yes },
  jobicy: { id: "jobicy", label: "Jobicy", creditUrl: "https://jobicy.com", policy: "excerpt", read: jobicy, enabled: yes },
  arbeitnow: { id: "arbeitnow", label: "Arbeitnow", creditUrl: "https://www.arbeitnow.com", policy: "excerpt", read: arbeitnow, enabled: yes },
  usajobs: { id: "usajobs", label: "USAJOBS", creditUrl: "https://www.usajobs.gov", policy: "full", read: usajobs, enabled: () => usajobsConfigured() },
};

/** `greenhouse:acme`: the key a board is stored under in jobs.source and job_source_runs.source. */
export function sourceKey(b: Pick<Board, "provider" | "board">): string {
  return `${b.provider}:${b.board}`;
}

export function providerOf(source: string): Provider | null {
  return PROVIDERS[source.split(":")[0]] ?? null;
}

/** What to show next to a job: the provider's name, and a link when the source asks for a credit link. */
/**
 * What a job row says about where it came from: "Company site" when Lettr read it from the company's own hiring board,
 * "via Remote OK" when it came from a job site that collects listings. USAJOBS is the government's own listing site, so
 * it counts as a job site, not a company board.
 */
export function sourceLine(source: string): { text: string; companySite: boolean } {
  const p = providerOf(source);
  if (!p) return { text: "via the source site", companySite: false };
  const companySite = p.policy === "full" && p.id !== "usajobs";
  return { text: companySite ? "Company site" : `via ${p.label}`, companySite };
}

export function sourceCredit(source: string): { label: string; url: string | null } {
  const p = providerOf(source);
  return { label: p?.label ?? "the source site", url: p?.creditUrl ?? null };
}
