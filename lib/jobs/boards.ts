import type { Board } from "./types";

/**
 * The companies the feed reads. This is a STARTER list for staging: the board names are the ones
 * these providers' own public pages use, but none has been checked against the live feeds yet, and
 * the real list (the spec plans 200 to 500 companies) is Sagar's decision. The admin source-health
 * page shows any board that fails, so a wrong name is visible, not silent.
 * The aggregator feeds have one feed each ("feed").
 */
export const BOARDS: Board[] = [
  { provider: "greenhouse", board: "stripe", company: "Stripe" },
  { provider: "greenhouse", board: "airbnb", company: "Airbnb" },
  { provider: "greenhouse", board: "vercel", company: "Vercel" },
  { provider: "lever", board: "palantir", company: "Palantir" },
  { provider: "lever", board: "spotify", company: "Spotify" },
  { provider: "ashby", board: "linear", company: "Linear" },
  { provider: "ashby", board: "ramp", company: "Ramp" },
  { provider: "ashby", board: "notion", company: "Notion" },
  { provider: "remoteok", board: "feed" },
  { provider: "jobicy", board: "feed" },
  { provider: "arbeitnow", board: "feed" },
  { provider: "usajobs", board: "feed" },
];
