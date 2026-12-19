/** Why a member reports a job. Db-free so the dialog (a client component) can import it. Labels are the design's words. */
export const REPORT_REASONS = [
  "fee",
  "messaging",
  "fake",
  "closed",
  "other",
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_REASON_LABEL: Record<ReportReason, string> = {
  fee: "Asks me to pay a fee",
  messaging: "Asks me to move to WhatsApp or Telegram",
  fake: "Looks fake or misleading",
  closed: "The job is closed",
  other: "Something else",
};

export function isReportReason(v: unknown): v is ReportReason {
  return (
    typeof v === "string" && (REPORT_REASONS as readonly string[]).includes(v)
  );
}
