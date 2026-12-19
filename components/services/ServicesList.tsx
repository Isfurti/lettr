import Link from "next/link";
import { SERVICES, memberServiceHref } from "@/lib/services";

/**
 * The services as links. Shared by the top bar list, the phone list, the left menu and the public services column so they never
 * disagree. `showPremium` puts a "Premium" tag on the AI services: members use it only when they are known to be on the free plan,
 * the public services column also shows it to visitors.
 * The tag is real text, so a screen reader says "Cover letters, Premium". `compact` drops the one-line note (the left menu is narrow).
 */
/** Only a member known to be on the free plan sees the tag. Where the plan is not known, no tag is better than a wrong one. */
export function showsPremiumTag(plan: string | undefined): boolean {
  return plan !== undefined && plan !== "pro";
}

export function PremiumTag() {
  return (
    <span className="ml-2 inline-block rounded-full bg-gold-soft px-2 py-0.5 align-middle text-[11px] font-bold leading-tight text-ink">
      Premium
    </span>
  );
}

export function ServicesList({
  showPremium,
  compact = false,
  linkClassName,
  publicLinks = false,
  current,
}: {
  showPremium: boolean;
  compact?: boolean;
  linkClassName: string;
  /** Link to the public service pages (for browsing them) instead of where a member opens the feature. */
  publicLinks?: boolean;
  /** The public page being read: its link gets aria-current="page". Only used with publicLinks. */
  current?: string;
}) {
  return (
    <ul className="grid gap-0.5">
      {SERVICES.map((s) => (
        <li key={s.label}>
          <Link
            href={publicLinks ? s.href : memberServiceHref(s)}
            aria-current={
              publicLinks && current === s.href ? "page" : undefined
            }
            className={linkClassName}
          >
            <span className="block">
              <span
                className={compact ? "text-[13px]" : "text-[15px] font-bold"}
              >
                {s.label}
              </span>
              {showPremium && s.premium && <PremiumTag />}
              {!compact && (
                <span className="block text-[13px] font-medium leading-snug text-ink-soft">
                  {s.note}
                </span>
              )}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
