import Link from "next/link";
import type { FeedJob } from "@/lib/job-feed";
import { factsLine } from "@/lib/job-row";
import { LetterTile } from "@/components/home/FeedRows";
import { VisitorApply } from "@/components/jobs/VisitorApply";
import { VisitorRowIcons } from "@/components/jobs/VisitorRowIcons";

const btn =
  "inline-flex items-center gap-1.5 rounded-full px-3.5 min-h-11 md:min-h-9 text-[13px] font-bold border transition-colors";

/**
 * One job as the Search page shows it: the same row as the Home feed (title, "Company · place · mode · salary", hours ago
 * and where it came from, "N of 5 skills", Apply or View, Tailor my resume). Members get no Save and Hide here; a visitor gets
 * the two icons, which open the sign-in prompt. It is a server component, so the whole list is real links for search engines.
 */
export function JobRow({ job: j, signedIn }: { job: FeedJob; signedIn: boolean }) {
  return (
    <li className="flex gap-3 py-3.5 border-t border-[#f0ebdd] first:border-t-0">
      <LetterTile name={j.companyName} />
      <div className="flex-1 min-w-0">
        <h3 className="font-brand font-bold text-base leading-tight">
          <Link href={`/jobs/${j.slug}`} className="hover:text-brand-blue break-words">
            {j.title}
          </Link>
        </h3>
        <p className="text-[13px] mt-0.5 break-words">{factsLine(j)}</p>
        <p className="mt-1 text-xs text-ink-soft flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <span>{j.postedShort}</span>
          <span aria-hidden="true">·</span>
          {j.sourceText.startsWith("via ") ? (
            <span>
              via{" "}
              <a href={j.sourceHref} target="_blank" rel="nofollow noopener noreferrer" className="underline">
                {j.sourceLabel}
              </a>
            </span>
          ) : (
            <span>{j.sourceText}</span>
          )}
          {j.skillMatch && (
            <span className="ml-1 text-[11px] font-bold rounded-lg px-2 py-0.5 bg-brand-blue-soft text-brand-blue">
              {j.skillMatch.have} of {j.skillMatch.of} skills
            </span>
          )}
        </p>
        <div className="mt-2.5 flex flex-wrap gap-2">
          <VisitorApply
            href={j.applyUrl}
            label={j.applyLabel}
            ariaLabel={`${j.applyLabel} ${j.title} on ${j.sourceLabel}`}
            className={`${btn} bg-ink text-cream border-ink`}
            slug={j.slug}
            title={j.title}
            company={j.companyName}
            serverSignedIn={signedIn}
          />
          <Link href={`/jobs/${j.slug}/tailor`} className={`${btn} border-ink`}>
            Tailor my resume
          </Link>
          <VisitorRowIcons slug={j.slug} title={j.title} company={j.companyName} serverSignedIn={signedIn} />
        </div>
      </div>
    </li>
  );
}
