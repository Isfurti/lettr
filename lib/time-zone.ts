/** Time zones for job alert emails. No database here: client code and tests can import it. */

/** A valid IANA zone name ("America/New_York"), or null. */
export function validTimeZone(v: unknown): string | null {
  if (typeof v !== "string" || v.length === 0 || v.length > 64) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: v });
    return v;
  } catch {
    return null;
  }
}

/** India time is what every member had before zones were saved, so no zone means India. */
export function isIndiaZone(tz: string | null | undefined): boolean {
  return !tz || tz === "Asia/Kolkata" || tz === "Asia/Calcutta";
}

/** Hour (0 to 23) and weekday (0 = Sunday) of a moment in a zone. */
export function localParts(
  d: Date,
  tz: string | null | undefined,
): { hour: number; weekday: number } {
  const zone = validTimeZone(tz) ?? "Asia/Kolkata";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hour: "numeric",
    hourCycle: "h23",
    weekday: "short",
  }).formatToParts(d);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  const wd = parts.find((p) => p.type === "weekday")?.value ?? "Sun";
  return {
    hour,
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(wd),
  };
}

/** The local hour job alerts go out: 10:30, from a run at :30 past the hour. */
export const ALERT_LOCAL_HOUR = 10;
