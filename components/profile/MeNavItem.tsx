"use client";

import Link from "next/link";
import { signOut } from "next-auth/react";
import { useEffect, useId, useRef, useState } from "react";
import {
  Bell,
  ChevronDown,
  Crown,
  FileText,
  LifeBuoy,
  LogOut,
  Settings,
  ShieldAlert,
  UserRound,
} from "lucide-react";

export type MeMenuInfo = {
  name: string;
  headline: string;
  plan: string;
  proUntil: string | null;
  isAdmin: boolean;
};

const initials = (n: string) =>
  n
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "L";

const icon = "h-[18px] w-[18px] shrink-0 text-ink-soft";

const row =
  "flex w-full items-center gap-2.5 px-3 min-h-11 rounded-lg text-sm text-ink hover:bg-brand-blue-soft text-left";

/**
 * The "Me" item of the top bar. It is a real link to Edit profile, so without JavaScript it simply goes there. With JavaScript a plain
 * click opens the account list (Edit profile, Job alerts, Settings, Manage plan, Support, Policies, Sign out) instead. Escape and a click outside close it
 * and the focus goes back to the item. A disclosure, not role="menu": the rows are ordinary links.
 */
export function MeNavItem({
  className,
  active,
  info,
  children,
}: {
  className: string;
  active: boolean;
  info?: MeMenuInfo;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node))
        setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div
      ref={box}
      className="relative"
      onBlur={(e) => {
        // Tabbing out of the item and its list closes it.
        // Only when focus lands on something else (Safari gives a clicked button no focus, so a missing target is not "left").
        const to = e.relatedTarget as Node | null;
        if (open && to && !e.currentTarget.contains(to)) setOpen(false);
      }}
    >
      <Link
        ref={trigger}
        href="/dashboard/profile"
        aria-current={active ? "page" : undefined}
        aria-expanded={open}
        aria-controls={open ? "me-menu" : undefined}
        className={className}
        onClick={(e) => {
          // A new tab, a window or a modifier key keeps the plain link; only an ordinary click opens the list.
          if (
            e.defaultPrevented ||
            e.button !== 0 ||
            e.metaKey ||
            e.ctrlKey ||
            e.shiftKey ||
            e.altKey
          )
            return;
          e.preventDefault();
          setOpen((o) => !o);
        }}
      >
        {children}
      </Link>
      {open && (
        <div
          id="me-menu"
          className="absolute z-30 right-0 bottom-full mb-3 sm:bottom-auto sm:top-full sm:mt-3 sm:mb-0 w-72 max-w-[calc(100vw-1.5rem)] max-h-[65dvh] overflow-y-auto rounded-2xl border border-rule bg-white p-2 text-ink shadow-[0_8px_24px_rgba(4,22,50,0.18)]"
          onClick={(e) => {
            if ((e.target as HTMLElement).closest("a")) setOpen(false);
          }}
        >
          <MeMenuList info={info} />
        </div>
      )}
    </div>
  );
}

export const POLICY_LINKS = [
  { href: "/privacy", label: "Privacy policy" },
  { href: "/terms", label: "Terms of service" },
  { href: "/refund-policy", label: "Refund policy" },
  { href: "/delivery-policy", label: "Delivery policy" },
] as const;

/** "Policies" in the account list: a row that opens the four policy pages in place, so the list stays short. */
function PoliciesGroup() {
  const [open, setOpen] = useState(false);
  const listId = useId();
  // On a phone the account list opens upward from the bottom bar, so the policy links open above the row: the row stays where
  // the finger is and a second tap closes the group instead of landing on a link. From sm up the list opens downward, links below.
  return (
    <div className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((o) => !o)}
        className={`${row} order-2 sm:order-1`}
      >
        <FileText className={icon} strokeWidth={2} aria-hidden="true" />
        <span className="flex-1">Policies</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-ink-soft transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
          strokeWidth={2}
          aria-hidden="true"
        />
      </button>
      {open && (
        <div id={listId} className="order-1 sm:order-2 ml-4 border-l border-rule pl-2">
          {POLICY_LINKS.map((l) => (
            <Link key={l.href} href={l.href} className={row}>
              {l.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

/** What the open account list holds. Its own component so the rows (and their icons) can be rendered and checked without a browser. */
export function MeMenuList({ info }: { info?: MeMenuInfo }) {
  return (
    <>
      {info && (
        <div className="flex items-center gap-3 px-3 py-3 border-b border-rule mb-1">
          <span
            aria-hidden="true"
            className="w-11 h-11 shrink-0 rounded-full bg-gold flex items-center justify-center font-bold"
          >
            {initials(info.name)}
          </span>
          <span className="min-w-0">
            <span className="block font-bold truncate">{info.name}</span>
            {info.headline && (
              <span className="block text-xs text-ink-soft truncate">
                {info.headline}
              </span>
            )}
          </span>
        </div>
      )}
      <Link href="/dashboard/profile" className={row}>
        <UserRound className={icon} strokeWidth={2} aria-hidden="true" />
        Edit profile
      </Link>
      <Link href="/jobs/alerts" className={row}>
        <Bell className={icon} strokeWidth={2} aria-hidden="true" />
        Job alerts
      </Link>
      <Link href="/settings" className={row}>
        <Settings className={icon} strokeWidth={2} aria-hidden="true" />
        Settings
      </Link>
      <Link href="/pricing" className={row}>
        <Crown className={icon} strokeWidth={2} aria-hidden="true" />
        <span>
          Manage plan
          {info && (
            <span className="block text-[11px] text-ink-soft">
              {info.plan === "pro"
                ? info.proUntil
                  ? `Lettr Premium · active until ${info.proUntil}`
                  : "Lettr Premium"
                : "Free plan"}
            </span>
          )}
        </span>
      </Link>
      <Link href="/support" className={row}>
        <LifeBuoy className={icon} strokeWidth={2} aria-hidden="true" />
        Support
      </Link>
      <PoliciesGroup />
      {info?.isAdmin && (
        <Link href="/admin" className={row}>
          <ShieldAlert className={icon} strokeWidth={2} aria-hidden="true" />
          Admin Portal
        </Link>
      )}
      <div className="my-1.5 border-t border-rule" />
      <button
        type="button"
        onClick={() => signOut({ callbackUrl: "/" })}
        className={row}
      >
        <LogOut className={icon} strokeWidth={2} aria-hidden="true" />
        Sign out
      </button>
    </>
  );
}
