import { OG_IMAGE } from "@/lib/og";
import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { Reveal } from "@/components/Reveal";
import { Footer } from "@/components/Footer";
import { SiteHeader } from "@/components/SiteHeader";
import { CompareTable } from "@/components/pricing/CompareTable";
import { auth } from "@/lib/auth";
import { getActiveSubscriptionForUser, getUserById } from "@/lib/db";
import { getCountryFromHeaders } from "@/lib/pricing-region";
import { pricesForViewer, REGION_PRICES } from "@/lib/plans";
import { isAdminEmail } from "@/lib/admin-auth";
import { RegionPriceTable } from "@/components/RegionPriceTable";
import type { CheckoutState } from "@/components/ProCheckoutButton";
import { currencyAllowed, razorpayConfigured, subscriptionsEnabled } from "@/lib/razorpay";
import { formatProDate, hasPaidPro } from "@/lib/pro-pass";
import { ensureUserRegion } from "@/lib/user-region";
import { DAILY_LIMITS, PLAN_LIMITS, FREE_TRACKED_JOBS } from "@/lib/limits";
import { VisitorPremium, billingLine, type VisitorPlan } from "@/components/pricing/VisitorPremium";
import { MemberPremium, type MemberPlan, type MemberStatus } from "@/components/pricing/MemberPremium";

const PLAN_LIMITS_DAILY_PRO = DAILY_LIMITS.pro;

export const metadata: Metadata = {
  title: "Pricing | Lettr: Free Resume Builder, AI with Premium",
  description: "Free resume builder with a live ATS score and unlimited clean PDFs. Every AI tool is part of Premium: AI writing (fair use), cover letters, interview practice and exports.",
  alternates: { canonical: "/pricing" },
  openGraph: {
    images: [OG_IMAGE],
    title: "Lettr Pricing — Free to start, upgrade anytime",
    description: "Build and score your resume free and download unlimited clean PDFs. Premium adds every AI tool (fair use), every template and exports. Regional pricing available.",
    url: "/pricing",
  },
};

const FREE = PLAN_LIMITS.free;

const faqs = (open: boolean, renewing: boolean) => [
  renewing
    ? {
        q: "Does Premium renew automatically?",
        a: "Yes. Every plan renews automatically at the end of its period (every month or every 3 months) until you cancel. We email you 3 days before each renewal. Cancel any time from your dashboard and Premium keeps running until the end of the time you've paid for.",
      }
    : {
        q: "Does Premium renew automatically?",
        a: "No. Every plan is a one-time payment for 1 or 3 months, so there's nothing to cancel and you're never charged again by surprise. We email you a few days before Premium ends. Buy another pass any time and the new months are added after the time you have left.",
      },
  {
    q: "How does the resume score work?",
    a: "It's a real, deterministic check of your resume's structure — contact completeness, summary quality, whether your bullets use strong action verbs and quantified results, education, and skill count. It's not a black box: the Score tab tells you exactly what to fix next.",
  },
  {
    q: "What does the AI actually rewrite?",
    a: "Bullet points, your summary, cover letters, and resignation letters, generated fresh each time from your real experience — not filled-in templates.",
  },
  {
    q: "What's the difference between the Premium plans?",
    a: renewing
      ? "Nothing in what you get: Monthly and 3 months both unlock every Premium feature. The longer plans just cost less per month."
      : "Nothing in what you get: Monthly and the 3-month pass both unlock every Premium feature. The longer plans just cost less per month.",
  },
  open
    ? {
        q: "How can I pay?",
        a: "Through Razorpay, with UPI (Google Pay, PhonePe, Paytm and others), debit or credit cards, netbanking or wallets. You get a GST invoice on your dashboard straight after paying.",
      }
    : {
        q: "When can I buy Premium?",
        a: "Premium opens at launch. Until then, the free plan works as described, and your resumes will carry over when you upgrade.",
      },
  {
    q: "Is there a free plan?",
    a: `Yes. ${FREE.maxResumes} resume, 2 templates, the live ATS score, unlimited clean PDF downloads and a job tracker for up to ${FREE_TRACKED_JOBS} jobs. The AI tools are part of Premium. No credit card needed.`,
  },
  {
    q: "Why is the AI only in Premium?",
    a: "Every AI request costs us money, so all the AI tools come with Premium. Everything else on the free plan stays free.",
  },
  {
    q: "Do you offer refunds?",
    a: renewing
      ? "There's no money-back guarantee for now, so please try the free plan first. If you're charged twice or by mistake, tell us within 7 days and we'll refund it. To stop future charges, cancel from your dashboard before your next renewal."
      : "There's no money-back guarantee for now, so please try the free plan first. If you're charged twice or by mistake, tell us within 7 days and we'll refund it. Passes don't renew, so you won't be charged again unless you buy another one.",
  },
  {
    id: "fair-use",
    q: "Is Premium really unlimited?",
    a: `For normal job hunting, yes. To keep AI costs fair, every account has a daily limit, for example ${PLAN_LIMITS_DAILY_PRO.rewrite} AI rewrites, ${PLAN_LIMITS_DAILY_PRO.cover_letter} cover letters and ${PLAN_LIMITS_DAILY_PRO.agent} AI Agent messages a day on Premium. Limits reset at midnight India time.`,
  },
  {
    q: "Can I keep downloading PDFs on the free plan?",
    a: "Yes, as many as you like. PDFs are clean on every plan, with no watermark or Lettr branding.",
  },
];

export default async function PricingPage() {
  // Visitors who aren't signed in see the price for the country they browse from (US prices when it isn't known). Signed-in users see their
  // country's prices from their SAVED tier (what checkout will actually
  // charge); if they don't have one yet (Google/LinkedIn signups, older
  // accounts) it's detected and saved now.
  const session = await auth();
  const headersList = await headers();
  // A visitor gets the price of the country the request comes from (the edge sets the header); with no header it is US dollars.
  let { prices } = pricesForViewer(
    session?.user ? null : { country_code: getCountryFromHeaders(headersList), pricing_tier: null }
  );
  // Once Razorpay Subscriptions is on, every plan renews automatically.
  const renewing = subscriptionsEnabled();
  let compedPro = false;
  let subscribed = false;
  let retrying = false;
  let proUntil: string | null = null;
  let subPlan: string | null = null;
  let renewsOn: string | null = null;

  if (session?.user) {
    const userId = (session.user as { id: string }).id;
    const user = await getUserById(userId);
    if (user) {
      const withRegion = await ensureUserRegion(user, headersList);
      ({ prices } = pricesForViewer(withRegion));
      compedPro = withRegion.plan === "pro" && !withRegion.pro_until;
      if (hasPaidPro(withRegion) && withRegion.pro_until) proUntil = formatProDate(withRegion.pro_until);
      const sub = await getActiveSubscriptionForUser(withRegion.id);
      subscribed = Boolean(sub && !sub.cancel_at_cycle_end);
      // A renewal failed and Razorpay is retrying it: the plan is still running, so no second one can be started.
      retrying = sub?.status === "pending";
      subPlan = sub?.plan_id ?? null;
      renewsOn = sub?.current_end ? formatProDate(sub.current_end) : null;
    }
  }

  const checkout: CheckoutState = !razorpayConfigured()
    ? "closed"
    : !currencyAllowed(prices.currency)
    ? "unavailable"
    : !session?.user
    ? "signed-out"
    : compedPro
    ? "comped"
    : retrying
    ? "retrying"
    : subscribed
    ? "subscribed"
    : renewing && proUntil
    ? "has-pro"
    : "ready";
  const paymentsOpen = checkout !== "closed";
  // The admin sees every region's prices, not just their own country's.
  const isAdmin = isAdminEmail(session?.user?.email);
  const viewerRegion = Object.keys(REGION_PRICES).find((k) => REGION_PRICES[k] === prices);

  const visitorPlans: VisitorPlan[] = [
    { id: "monthly", title: "Monthly", price: prices.format(prices.monthly), billing: billingLine("monthly", renewing) },
    { id: "quarter", title: "Every 3 months", price: prices.format(prices.quarter), billing: billingLine("quarter", renewing) },
  ];
  const memberPlans: MemberPlan[] = [
    { ...visitorPlans[0], addLabel: "Add 1 month" },
    { ...visitorPlans[1], addLabel: "Add 3 months" },
  ];
  const status: MemberStatus = compedPro
    ? { kind: "comped" }
    : retrying
    ? { kind: "retrying", plan: subPlan }
    : subscribed
    ? { kind: "renewing", plan: subPlan, renewsOn }
    : proUntil
    ? { kind: "pass", until: proUntil }
    : { kind: "free" };

  const H2 = "font-brand font-extrabold text-[32px] sm:text-[44px] leading-[1.05] tracking-tight";

  return (
    <main className="flex-1 bg-cream text-ink">
      <SiteHeader signedIn={Boolean(session?.user)} active="Me" />
      {!session?.user && <VisitorPremium plans={visitorPlans} checkout={checkout} gst={prices.currency === "INR"} currency={prices.currency} />}
      {session?.user && (
        <MemberPremium
          plans={memberPlans}
          checkout={checkout}
          gst={prices.currency === "INR"}
          currency={prices.currency}
          status={status}
          renewing={renewing}
        />
      )}
      {isAdmin && (
        <section className="max-w-[1000px] mx-auto w-full px-4 sm:px-8 pb-12">
          <h2 className="font-brand font-extrabold text-2xl">All prices by country</h2>
          <p className="mt-1 mb-4 text-sm text-slate">
            Only you see this, as the admin. Visitors who aren&apos;t signed in see the price for the country they browse from (USA
            prices when it is unknown); signed-in people see their own country&apos;s row (yours is highlighted).
          </p>
          <RegionPriceTable highlight={viewerRegion} />
        </section>
      )}

      <section id="compare" className="max-w-[1000px] mx-auto w-full px-4 sm:px-8 pb-12 sm:pb-16 scroll-mt-6">
        <h2 className="font-brand font-extrabold text-2xl">Free and Premium</h2>
        <p className="mt-1 mb-4 text-slate">Basic job search is free. AI help is Premium.</p>
        <CompareTable />
      </section>

      <section className="max-w-5xl mx-auto w-full px-4 sm:px-8 py-16 sm:py-20">
        <div className="grid lg:grid-cols-[1fr_1.6fr] gap-10">
          <Reveal>
            <h2 className={H2}>Questions</h2>
            <p className="mt-3 text-slate">
              Can&apos;t find what you&apos;re looking for?{" "}
              <Link href="/support" className="font-bold text-brand-blue hover:underline">
                Ask us
              </Link>
              .
            </p>
          </Reveal>
          <div className="flex flex-col gap-3">
            {faqs(paymentsOpen, renewing).map((f) => (
              <details key={f.q} id={"id" in f ? f.id : undefined} className="group bg-white rounded-2xl border border-rule open:border-ink transition-colors">
                <summary className="cursor-pointer list-none flex items-center justify-between gap-4 min-h-14 px-5 py-4 font-bold text-lg [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <span aria-hidden="true" className="shrink-0 w-8 h-8 rounded-full bg-brand-blue-soft text-brand-blue flex items-center justify-center text-xl font-extrabold transition-transform group-open:rotate-45">+</span>
                </summary>
                <p className="px-5 pb-5 -mt-1 text-slate leading-relaxed">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <Footer />
    </main>
  );
}
