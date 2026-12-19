import { MemberMenu } from "@/components/profile/MemberMenu";
import {
  MemberTopBar,
  type MemberTab,
} from "@/components/profile/MemberTopBar";
import { OwnCardPanel } from "@/components/profile/OwnCardPanel";
import type { OwnCard } from "@/lib/own-card";

/**
 * The layout every signed-in page shares, from the member design: the top bar (the current tab in gold), your counts
 * card with the dashboard options under it on the left, the page in the middle, and an optional right column.
 * Below the md width it is one column and the left cards are hidden (the phone design).
 */
export function MemberShell({
  active,
  me,
  isAdmin,
  right,
  countRows,
  phoneMenu = true,
  children,
}: {
  active?: MemberTab;
  me: OwnCard;
  isAdmin: boolean;
  right?: React.ReactNode;
  /** Replaces the counts under the name in the left card (see OwnCardPanel). */
  countRows?: readonly (readonly [string, number])[];
  /** On a phone the left cards are hidden, so the account menu (dashboard, help, sign out) goes under the page. The Home design leaves it out. */
  phoneMenu?: boolean;
  children: React.ReactNode;
}) {
  const cols = right
    ? "md:grid-cols-[158px_minmax(0,1fr)] lg:grid-cols-[158px_minmax(0,1fr)_220px]"
    : "md:grid-cols-[158px_minmax(0,1fr)]";
  return (
    <>
      <MemberTopBar
        active={active}
        me={{
          name: me.name,
          headline: me.headline,
          plan: me.plan,
          proUntil: me.proUntil,
          isAdmin,
        }}
      />
      <main className="flex-1 bg-cream text-ink">
        <div
          className={`max-w-6xl mx-auto px-4 sm:px-6 pt-8 pb-24 sm:pb-8 md:grid ${cols} md:gap-4 md:items-start`}
        >
          <div className="hidden md:grid gap-3">
            <OwnCardPanel me={me} rows={countRows} />
            <MemberMenu
              isAdmin={isAdmin}
              plan={me.plan}
              proUntil={me.proUntil}
            />
          </div>
          <div className="min-w-0">
            {children}
            {phoneMenu && (
              <div className="md:hidden mt-6">
                <MemberMenu
                  isAdmin={isAdmin}
                  plan={me.plan}
                  proUntil={me.proUntil}
                />
              </div>
            )}
          </div>
          {right && (
            <>
              {/* Wide screens: a third column. Tablets: under the page. Phones: left out, like the design. */}
              <div className="hidden lg:grid gap-3">{right}</div>
              <div className="hidden md:grid lg:hidden gap-3 col-start-2 mt-3">
                {right}
              </div>
            </>
          )}
        </div>
      </main>
    </>
  );
}
