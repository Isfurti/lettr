// Pure helpers for a job row. Kept apart from lib/job-feed.ts, which reads the database, because the client-side
// feed rows import this and a client bundle must never pull in the database driver.

/** "Company · place · mode · salary": what a row says under its title, leaving out what is missing and not saying Remote twice. */
export function factsLine(j: { companyName: string; place: string; mode: string; salary: string }): string {
  const modeIsInPlace = j.mode !== "" && j.place.toLowerCase().includes(j.mode.toLowerCase());
  return [j.companyName, j.place, modeIsInPlace ? "" : j.mode, j.salary].filter(Boolean).join(" · ");
}

