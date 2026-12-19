import {
  FREE_JOB_ALERTS,
  FREE_SUGGESTED_PER_DAY,
  FREE_TRACKED_JOBS,
} from "@/lib/limits";

/** One cell of the Compare plans table: ticked, not included, or a few words. */
export type CompareCell = boolean | string;
export type CompareRow = {
  feature: string;
  free: CompareCell;
  pro: CompareCell;
};

/**
 * The rows of /pricing/compare, in the order of the design. Every value is what the app does: AI help is Premium only, so a Free
 * member gets none of it, and the numbers come from the same limits the app enforces. The AI fit label is not listed because it
 * does not exist yet.
 */
export const COMPARE_ROWS: CompareRow[] = [
  { feature: "Job feed and search", free: true, pro: true },
  {
    feature: "Job alerts by email",
    free: `Up to ${FREE_JOB_ALERTS} alerts`,
    pro: "Unlimited",
  },
  {
    feature: "Suggested jobs each day",
    free: `${FREE_SUGGESTED_PER_DAY} a day`,
    pro: "No limit",
  },
  { feature: "Matching by skills", free: true, pro: true },
  {
    feature: "Job tracker",
    free: `Up to ${FREE_TRACKED_JOBS} jobs`,
    pro: "Unlimited",
  },
  { feature: "Tailor my resume", free: false, pro: true },
  { feature: "Cover letters", free: false, pro: true },
  { feature: "Interview practice", free: false, pro: true },
];
