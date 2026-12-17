import type { Metadata } from "next";
import Link from "next/link";
import { PublicNav } from "@/components/PublicNav";
import { Footer } from "@/components/Footer";
import { alertForToken, describeQuery } from "@/lib/job-alerts";
import { UnsubscribeButton } from "@/components/jobs/UnsubscribeButton";

export const metadata: Metadata = { title: "Unsubscribe from a job alert | Lettr", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

type SP = Promise<Record<string, string | string[] | undefined>>;

/**
 * Where the link in an alert email lands. Opening it only shows what would stop: the confirm button does the
 * unsubscribe (a POST), so a mail scanner that opens every link cannot unsubscribe anyone by accident.
 */
export default async function UnsubscribePage({ searchParams }: { searchParams: SP }) {
  const raw = (await searchParams).token;
  const token = typeof raw === "string" ? raw : "";
  const alert = await alertForToken(token);
  return (
    <div className="flex-1 flex flex-col bg-cream text-ink">
      <PublicNav />
      <main className="flex-1 max-w-[640px] mx-auto w-full px-4 sm:px-8 py-14">
        <h1 className="font-brand font-extrabold text-[26px] sm:text-[30px] leading-tight tracking-tight">Unsubscribe from a job alert</h1>
        {alert ? (
          <>
            <p className="mt-4 text-lg text-slate">
              Stop emailing new jobs for <strong className="text-ink">{describeQuery(alert.query)}</strong>? Your other alerts are not affected.
            </p>
            <div className="mt-6">
              <UnsubscribeButton token={token} />
            </div>
          </>
        ) : (
          <p className="mt-4 text-lg text-slate">
            This alert is already gone, or the link isn&apos;t valid. If you still get emails you don&apos;t want, manage your alerts from your{" "}
            <Link href="/jobs/alerts" className="font-bold text-brand-blue underline">
              alerts page
            </Link>
            .
          </p>
        )}
      </main>
      <Footer />
    </div>
  );
}
