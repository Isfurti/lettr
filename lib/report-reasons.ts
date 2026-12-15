// Kept apart from lib/member-profile.ts so client components can use it without pulling in the database.
export const REPORT_REASONS = ["not_me", "private_info", "harassment", "spam", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  not_me: "This is not me or it is someone else's resume",
  private_info: "It shows private information",
  harassment: "Harassment or abuse",
  spam: "Spam or an advert",
  other: "Something else",
};
