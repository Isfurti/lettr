import type { Metadata } from "next";
import Link from "next/link";
import { Footer } from "@/components/Footer";
import { SiteHeader } from "@/components/SiteHeader";
import { CompareTable } from "@/components/pricing/CompareTable";
import { auth } from "@/lib/auth";
import { getUserById } from "@/lib/db";

export const metadata: Metadata = {
  title: "Free and Premium | Lettr",
  description:
    "What Free and Premium include on Lettr, side by side. Basic job search is free. AI help is Premium.",
  alternates: { canonical: "/pricing/compare" },
};

/** Compare plans: the same table for everyone. Someone who already has Premium is not asked to upgrade. */
export default async function ComparePlansPage() {
  const session = await auth();
  let hasPremium = false;
  if (session?.user) {
    const user = await getUserById((session.user as { id: string }).id);
    hasPremium = user?.plan === "pro";
  }
  return (
    <main className="flex-1 bg-cream text-ink">
      <SiteHeader signedIn={Boolean(session?.user)} active="Me" />
      <div className="max-w-[1000px] mx-auto w-full px-4 sm:px-8 pt-10 sm:pt-14 pb-16 sm:pb-24">
        <h1 className="font-brand font-extrabold text-[32px] sm:text-[40px] leading-tight tracking-tight">
          Free and Premium
        </h1>
        <p className="mt-1 mb-6 text-slate">
          Basic job search is free. AI help is Premium.
        </p>
        <CompareTable />
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          {!hasPremium && (
            <Link
              href="/pricing#plans"
              className="inline-flex items-center justify-center min-h-12 px-8 rounded-full bg-gold text-ink font-extrabold"
            >
              Upgrade to Premium
            </Link>
          )}
          <Link
            href="/pricing"
            className="inline-flex items-center justify-center min-h-12 px-8 rounded-full border border-rule font-extrabold"
          >
            Back to Premium
          </Link>
        </div>
      </div>
      <Footer />
    </main>
  );
}
