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
  // India-hiring companies, added 16 Dec after the admin board check showed each board exists and has India jobs.
  { provider: "greenhouse", board: "groww", company: "Groww" },
  { provider: "lever", board: "cred", company: "CRED" },
  { provider: "lever", board: "meesho", company: "Meesho" },
  { provider: "lever", board: "paytm", company: "Paytm" },
  { provider: "greenhouse", board: "druva", company: "Druva" },
  { provider: "ashby", board: "atlan", company: "Atlan" },
  { provider: "lever", board: "mindtickle", company: "MindTickle" },
  { provider: "greenhouse", board: "zscaler", company: "Zscaler" },
  { provider: "greenhouse", board: "rubrik", company: "Rubrik" },
  { provider: "greenhouse", board: "databricks", company: "Databricks" },
  { provider: "lever", board: "zeta", company: "Zeta" },
  { provider: "remoteok", board: "feed" },
  { provider: "jobicy", board: "feed" },
  { provider: "arbeitnow", board: "feed" },
  { provider: "usajobs", board: "feed" },
];
