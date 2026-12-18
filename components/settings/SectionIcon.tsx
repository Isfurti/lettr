import {
  Bell,
  Crown,
  Database,
  Lock,
  Sparkles,
  UserRound,
  type LucideIcon,
} from "lucide-react";

/** The icon for each part of the Settings page, shared by the section buttons at the top and the headings below them. */
export const SECTION_ICONS = {
  account: UserRound,
  alerts: Bell,
  privacy: Lock,
  plan: Crown,
  data: Database,
  // The two switches inside "Email and alerts".
  jobAlerts: Bell,
  suggestedJobs: Sparkles,
} as const satisfies Record<string, LucideIcon>;

export type SectionIconName = keyof typeof SECTION_ICONS;

/** A small decorative icon: the words next to it carry the meaning, so it is hidden from screen readers. */
export function SectionIcon({
  name,
  className = "w-[18px] h-[18px]",
}: {
  name: SectionIconName;
  className?: string;
}) {
  const Icon = SECTION_ICONS[name];
  return (
    <Icon
      className={`${className} shrink-0`}
      aria-hidden="true"
      strokeWidth={2}
    />
  );
}
