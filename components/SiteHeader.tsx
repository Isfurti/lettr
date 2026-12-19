import { PublicNav } from "@/components/PublicNav";
import { MemberTopBar, type MemberTab } from "@/components/profile/MemberTopBar";

/**
 * The header for pages anyone can open. A signed-in member gets the member bar (logo, search, Home, Jobs, Tracker, Me),
 * the same one as on the tracker, so the header does not change when they move between pages. A visitor gets the public
 * header. `signedIn` comes from the server (`auth()`), so there is no flash of the wrong header.
 */
export function SiteHeader({ signedIn, active }: { signedIn: boolean; active?: MemberTab }) {
  return signedIn ? <MemberTopBar active={active} /> : <PublicNav />;
}
