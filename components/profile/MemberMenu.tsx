"use client";

import Link from "next/link";
import { signOut } from "next-auth/react";
import {
  Home,
  Briefcase,
  Mic,
  LayoutTemplate,
  MessageSquare,
  LifeBuoy,
  Crown,
  ShieldAlert,
  Download,
  Globe,
  LogOut,
} from "lucide-react";
import { InstallAppButton } from "@/components/AppInstall";

const ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: Home },
  { href: "/dashboard/applications", label: "Applications", icon: Briefcase },
  { href: "/dashboard/interview", label: "Interview practice", icon: Mic },
  { href: "/templates", label: "Templates", icon: LayoutTemplate },
  { href: "/dashboard/feedback", label: "Feedback", icon: MessageSquare },
  { href: "/support", label: "Help", icon: LifeBuoy },
] as const;

const row =
  "flex w-full items-center gap-2.5 px-3 min-h-11 md:min-h-10 rounded-lg text-[13px] text-ink hover:bg-brand-blue-soft";
const iconClass = "w-4 h-4 shrink-0";

/**
 * The dashboard's options, shown under the counts card on a profile page: the same pages as the dashboard menu
 * (components/AppSidebar.tsx), without Profile: this page is the profile. Admin Portal is for admins only. Premium members see their plan, free members a Go Premium link.
 */
export function MemberMenu({
  isAdmin,
  plan,
  proUntil,
}: {
  isAdmin: boolean;
  plan: string;
  /** When paid Premium ends, formatted. Shown under "Your plan". */
  proUntil?: string | null;
}) {
  return (
    <nav
      aria-label="Your account"
      className="bg-white border border-rule rounded-2xl p-2"
    >
      {ITEMS.map((i) => (
        <Link key={i.href} href={i.href} className={row}>
          <i.icon className={iconClass} strokeWidth={2} aria-hidden="true" />
          {i.label}
        </Link>
      ))}
      <Link href="/pricing" className={row}>
        <Crown className={iconClass} strokeWidth={2} aria-hidden="true" />
        {plan === "pro" ? (
          <span>
            Your plan
            {proUntil && (
              <span className="block text-[11px] text-ink-soft">
                Active until {proUntil}
              </span>
            )}
          </span>
        ) : (
          "Go Premium"
        )}
      </Link>
      <div className="my-1.5 border-t border-rule" />
      {isAdmin && (
        <Link href="/admin" className={row}>
          <ShieldAlert
            className={iconClass}
            strokeWidth={2}
            aria-hidden="true"
          />
          Admin Portal
        </Link>
      )}
      <InstallAppButton
        icon={<Download className={iconClass} strokeWidth={2} />}
        label="Install the app"
        className={`${row} font-bold`}
      />
      <Link href="/" className={row}>
        <Globe className={iconClass} strokeWidth={2} aria-hidden="true" />
        Lettr homepage
      </Link>
      <button
        type="button"
        onClick={() => signOut({ callbackUrl: "/" })}
        className={row}
      >
        <LogOut className={iconClass} strokeWidth={2} aria-hidden="true" />
        Sign out
      </button>
    </nav>
  );
}
