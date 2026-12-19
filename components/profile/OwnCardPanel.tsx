import Link from "next/link";
import type { OwnCard } from "@/lib/own-card";

const initials = (n: string) =>
  n
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "L";

/**
 * The left card of the member design: who you are and where your job search stands. Initials only, never a photo.
 * The whole card is one link to your profile (the "Profile settings" link stretches over it), so there is a single link, not nested ones.
 */
export function OwnCardPanel({ me, rows }: { me: OwnCard; /** Replaces the four job-search counts, for a page with its own (the alerts page shows alerts). */ rows?: readonly (readonly [string, number])[] }) {
  const lines: readonly (readonly [string, number])[] = rows ?? [
    ["Suggested", me.counts.suggested],
    ["Saved", me.counts.saved],
    ["Applied", me.counts.applied],
    ["Interview", me.counts.interview],
  ];
  return (
    <aside
      className="relative bg-white border border-rule rounded-2xl overflow-hidden hover:border-ink focus-within:ring-2 focus-within:ring-gold"
      aria-label="Your job search"
    >
      <div className="h-11 bg-ink" />
      <div className="px-3 pb-4">
        <div
          aria-hidden="true"
          className="-mt-6 w-12 h-12 rounded-full bg-gold border-[3px] border-white flex items-center justify-center font-bold"
        >
          {initials(me.name)}
        </div>
        <p className="mt-2 font-bold text-sm">{me.name}</p>
        {me.headline && (
          <p className="text-xs text-ink-soft mt-0.5">{me.headline}</p>
        )}
        <Link
          href="/dashboard/profile"
          className="mt-3 inline-block text-xs font-bold underline outline-none after:absolute after:inset-0 after:content-['']"
        >
          Profile settings
        </Link>
      </div>
      <dl className="border-t border-rule px-3 py-3 text-xs grid gap-2">
        {lines.map(([label, n]) => (
          <div key={label} className="flex justify-between">
            <dt>{label}</dt>
            <dd className="font-bold">{n}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}
