"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";

/**
 * The header for visitors, as designed: a navy bar with the Lettr wordmark, then Guides, Premium, Sign in and Join free.
 * On a phone it is the wordmark alone, centred, as in the design (the side cells are empty there). The services live in the
 * footer and in the left column of the service pages. A signed-in member who opens a page that still uses this header gets
 * Guides, Premium and a Dashboard button in place of Sign in and Join free.
 */
export function PublicNav() {
  const { data: session, status } = useSession();
  const pathname = usePathname();
  const isLoggedIn = status === "authenticated" && Boolean(session?.user);
  const here = (href: string) => (pathname === href || pathname?.startsWith(`${href}/`) ? ("page" as const) : undefined);
  const FOCUS = "focus-visible:outline-2 focus-visible:outline-gold focus-visible:outline-offset-2";

  return (
    <header className="relative z-40 bg-ink text-cream">
      <div className="mx-auto w-full max-w-[1280px] px-4 sm:px-[50px] h-14 sm:h-[60px] grid grid-cols-[1fr_auto_1fr] sm:flex items-center gap-3 sm:gap-6">
        <span aria-hidden="true" className="sm:hidden" />
        <Link
          href="/"
          aria-label="Lettr, go to Home"
          className={`inline-flex items-center justify-center min-h-11 ${FOCUS} font-brand text-[22px] sm:text-2xl font-bold text-cream`}
        >
          Lettr
        </Link>
        <nav aria-label="Main" className="hidden sm:flex ml-auto items-center gap-[26px] text-sm font-bold">
          <Link href="/guides" aria-current={here("/guides")} className={`inline-flex items-center min-h-11 hover:text-gold aria-[current=page]:text-gold transition-colors ${FOCUS}`}>
            Guides
          </Link>
          <Link href="/pricing" aria-current={here("/pricing")} className={`inline-flex items-center min-h-11 hover:text-gold aria-[current=page]:text-gold transition-colors ${FOCUS}`}>
            Premium
          </Link>
          {isLoggedIn ? (
            <Link href="/dashboard" className={`inline-flex items-center min-h-11 px-[14px] rounded-full bg-gold text-ink font-bold ${FOCUS}`}>
              Dashboard
            </Link>
          ) : (
            <>
              <Link
                href="/login"
                aria-current={here("/login")}
                className={`inline-flex items-center min-h-11 px-[14px] rounded-full border border-[#5b6b85] text-cream font-bold hover:bg-white/10 ${FOCUS}`}
              >
                Sign in
              </Link>
              <Link href="/signup" aria-current={here("/signup")} className={`inline-flex items-center min-h-11 px-[14px] rounded-full bg-gold text-ink font-bold ${FOCUS}`}>
                Join free
              </Link>
            </>
          )}
        </nav>
        <span aria-hidden="true" className="sm:hidden" />
      </div>
    </header>
  );
}
