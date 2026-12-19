import Link from "next/link";
import { Logo } from "@/components/Logo";
import { MeNavItem, type MeMenuInfo } from "@/components/profile/MeNavItem";
import { ServicesNavItem } from "@/components/services/ServicesNavItem";
import { showsPremiumTag } from "@/components/services/ServicesList";

const icon = {
  width: 22,
  height: 22,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

const ITEMS = [
  {
    href: "/home",
    label: "Home",
    glyph: (
      <path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
    ),
  },
  {
    href: "/jobs",
    label: "Jobs",
    glyph: (
      <>
        <rect x="3" y="7" width="18" height="13" rx="2" />
        <path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2" />
      </>
    ),
  },
  {
    href: "/dashboard/applications",
    label: "Tracker",
    glyph: (
      <>
        <rect x="3" y="4" width="5" height="16" rx="1" />
        <rect x="10" y="4" width="5" height="11" rx="1" />
        <rect x="17" y="4" width="4" height="7" rx="1" />
      </>
    ),
  },
  {
    // Not a page: a button that opens the list of services (see ServicesNavItem).
    href: "",
    label: "Services",
    glyph: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </>
    ),
  },
  {
    href: "/dashboard/profile",
    label: "Me",
    glyph: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21c0-4 4-6 8-6s8 2 8 6" />
      </>
    ),
  },
] as const;

/**
 * The top bar from the member design: logo, search, then Home, Jobs, Tracker, Services and Me. The design's Network item is left out
 * until the people features exist (release 2). Search goes to the jobs search.
 * The tab you are on is gold. On a phone it is the phone design: a centred wordmark with a search button on top, and the five items in a pill bar at
 * the bottom of the screen with 44px targets. From the sm width up it is one bar, like the tablet design.
 */
export type MemberTab = "Home" | "Jobs" | "Tracker" | "Me";

export function MemberTopBar({
  active,
  me,
}: {
  active?: MemberTab;
  /** Name, plan and admin flag for the Me list. Pages that do not have them still get the list, without the header row. */ me?: MeMenuInfo;
}) {
  return (
    <header className="bg-ink text-cream">
      <div className="max-w-6xl mx-auto h-14 sm:h-[60px] px-3 sm:px-6 grid grid-cols-[1fr_auto_1fr] sm:flex items-center gap-3 sm:gap-4">
        <span className="sm:hidden" />
        <Link
          href="/home"
          className="sm:hidden font-brand font-bold text-[22px] text-center"
        >
          Lettr
        </Link>
        <div className="hidden sm:block">
          <Logo dark compact />
        </div>
        <Link
          href="/jobs"
          aria-label="Search jobs"
          className="sm:hidden justify-self-end w-11 h-11 flex items-center justify-center"
        >
          <svg {...icon}>
            <circle cx="11" cy="11" r="6.5" />
            <path d="M16 16l5 5" />
          </svg>
        </Link>
        <form
          action="/jobs"
          method="get"
          role="search"
          className="hidden sm:block sm:flex-1 sm:max-w-[380px]"
        >
          <label className="sr-only" htmlFor="member-search">
            Search jobs
          </label>
          <input
            id="member-search"
            name="q"
            type="search"
            placeholder="Search jobs"
            className="w-full rounded-full bg-[#14264a] text-cream placeholder:text-cream/60 px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-gold"
          />
        </form>
        <nav
          aria-label="Main"
          className="fixed z-20 left-3 right-3 bottom-3 h-16 rounded-full bg-ink shadow-[0_8px_24px_rgba(4,22,50,0.28)] flex items-center justify-around px-1.5 sm:static sm:z-auto sm:h-auto sm:ml-auto sm:rounded-none sm:bg-transparent sm:shadow-none sm:justify-start sm:gap-5 sm:px-0"
        >
          {ITEMS.map((i) => {
            const className = `min-w-11 min-h-11 px-2 flex flex-col items-center justify-center gap-0.5 rounded-full text-[11px] sm:text-xs font-bold leading-tight sm:hover:text-gold ${
              i.label === active
                ? "bg-gold text-ink sm:bg-transparent sm:text-gold"
                : ""
            }`;
            const body = (
              <>
                <svg {...icon}>{i.glyph}</svg>
                {i.label}
              </>
            );
            if (i.label === "Services")
              return (
                <ServicesNavItem
                  key={i.label}
                  className={className}
                  // A tag only where the plan is known and free: pages that do not pass `me` show none rather than guess.
                  showPremium={showsPremiumTag(me?.plan)}
                >
                  {body}
                </ServicesNavItem>
              );
            return i.label === "Me" ? (
              <MeNavItem
                key={i.label}
                className={className}
                active={i.label === active}
                info={me}
              >
                {body}
              </MeNavItem>
            ) : (
              <Link
                key={i.label}
                href={i.href}
                aria-current={i.label === active ? "page" : undefined}
                className={className}
              >
                {body}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
