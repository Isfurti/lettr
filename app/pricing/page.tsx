import { OG_IMAGE } from "@/lib/og";
import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { Reveal } from "@/components/Reveal";
import { Footer } from "@/components/Footer";
import { PublicNav } from "@/components/PublicNav";
import { auth } from "@/lib/auth";
import { getActiveSubscriptionForUser, getUserById } from "@/lib/db";
import { TEMPLATE_IDS } from "@/lib/templates";
import { getCountryFromHeaders } from "@/lib/pricing-region";
import { pricesForViewer, savingsPercent, perMonth, REGION_PRICES, toCents } from "@/lib/plans";
import { isAdminEmail } from "@/lib/admin-auth";
import { RegionPriceTable } from "@/components/RegionPriceTable";
import { agentMonthlyCap } from "@/lib/ai-costs";
import { ProPlanPicker, type PickerPlan } from "@/components/ProPlanPicker";
import type { CheckoutState } from "@/components/ProCheckoutButton";
import { currencyAllowed, razorpayConfigured, subscriptionsEnabled } from "@/lib/razorpay";
import { formatProDate, hasPaidPro } from "@/lib/pro-pass";
import { ensureUserRegion } from "@/lib/user-region";
import { DAILY_LIMITS, PLAN_LIMITS, FREE_TRACKED_JOBS } from "@/lib/limits";
import { PrivacyNote } from "@/components/PrivacyNote";
import { VisitorPremium, billingLine, type VisitorPlan } from "@/components/pricing/VisitorPremium";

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
const PRO = PLAN_LIMITS.pro;

const COMPARISON: { feature: string; free: string | boolean; pro: string | boolean }[] = [
  { feature: "Resumes", free: String(FREE.maxResumes), pro: "Unlimited" },
  { feature: "Templates", free: "2 (Classic, Modern)", pro: `All ${TEMPLATE_IDS.length}` },
  { feature: "PDF downloads", free: "First one clean, then with a small Lettr line", pro: "Unlimited, no branding" },
  { feature: "Word (.docx) and Google Drive export", free: false, pro: true },
  { feature: "Live ATS score", free: true, pro: true },
  { feature: "Missing keywords for a job post", free: `First ${FREE.keywordsShown}`, pro: "All of them" },
  { feature: "Resume quality score", free: "Score + next best fix", pro: "Full breakdown" },
  { feature: "AI bullet & summary rewriting", free: false, pro: "Unlimited (fair use)" },
  { feature: "AI cover letters", free: false, pro: "Unlimited (fair use), best writing model" },
  { feature: "ATS analyst (AI advice and rewrites)", free: false, pro: `${PRO.atsAnalyst} a month` },
  { feature: "Import a resume from PDF or Word (AI)", free: false, pro: true },
  { feature: "Resume checker (upload a file)", free: false, pro: true },
  { feature: "Tailor your resume to a job post (saved versions)", free: false, pro: `${PRO.tailor} a month` },
  { feature: "AI resume fixer (one-click rewrites for tips)", free: "Rule-based fixes only", pro: `${PRO.aiFixes} a month` },
  { feature: "Fresher bullet drafts (guided, for first resumes)", free: "Layout only", pro: "Unlimited (fair use)" },
  { feature: "LinkedIn profile rewrite", free: false, pro: `${PRO.linkedin} a month` },
  { feature: "Interview practice with AI feedback", free: false, pro: `${PRO.interviewSets} a month` },
  { feature: "Follow-up email drafts for jobs you applied to", free: false, pro: `${PRO.followUp} a month` },
  { feature: "AI Resume Agent (chat editing)", free: false, pro: true },
  { feature: "AI resignation letters", free: false, pro: true },
  { feature: "Job application tracker", free: `Up to ${FREE_TRACKED_JOBS} jobs`, pro: "Unlimited" },
  { feature: "Any accent colour", free: "8 preset colours", pro: "Any colour" },
];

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
  let { prices, tier } = pricesForViewer(
    session?.user ? null : { country_code: getCountryFromHeaders(headersList), pricing_tier: null }
  );
  // Once Razorpay Subscriptions is on, every plan renews automatically.
  const renewing = subscriptionsEnabled();
  let compedPro = false;
  let subscribed = false;
  let retrying = false;
  let proUntil: string | null = null;

  if (session?.user) {
    const userId = (session.user as { id: string }).id;
    const user = await getUserById(userId);
    if (user) {
      const withRegion = await ensureUserRegion(user, headersList);
      ({ prices, tier } = pricesForViewer(withRegion));
      compedPro = withRegion.plan === "pro" && !withRegion.pro_until;
      if (hasPaidPro(withRegion) && withRegion.pro_until) proUntil = formatProDate(withRegion.pro_until);
      const sub = await getActiveSubscriptionForUser(withRegion.id);
      subscribed = Boolean(sub && !sub.cancel_at_cycle_end);
      // A renewal failed and Razorpay is retrying it: the plan is still running, so no second one can be started.
      retrying = sub?.status === "pending";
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

  const months = { monthly: 1, quarter: 3 } as const;
  const pickerPlans: PickerPlan[] = (
    [
      { id: "monthly", tab: "Monthly", name: "1 month", blurb: renewing ? "A quick push. Cancel any time." : "A quick push. Pay once, no renewal.", amount: prices.monthly, period: renewing ? "a month" : "for 1 month", addLabel: "Add 1 month" },
      { id: "quarter", tab: "3 months", name: "3 months", blurb: "Made for one focused job search.", amount: prices.quarter, period: renewing ? "every 3 months" : "for 3 months", addLabel: "Add 3 months" },
    ] as const
  ).map((p) => {
    const saved = toCents(prices.monthly * months[p.id] - p.amount);
    return {
      id: p.id,
      tab: p.tab,
      name: p.name,
      blurb: p.blurb,
      price: prices.format(p.amount),
      period: p.period,
      note:
        p.id === "monthly"
          ? ""
          : `${prices.format(perMonth(prices, p.id))} a month${saved > 0 ? ` · you save ${prices.format(saved)}` : ""}`,
      savePercent: savingsPercent(prices, p.id),
      addLabel: p.addLabel,
    };
  });

  const visitorPlans: VisitorPlan[] = [
    { id: "monthly", title: "Monthly", price: prices.format(prices.monthly), billing: billingLine("monthly", renewing) },
    { id: "quarter", title: "Every 3 months", price: prices.format(prices.quarter), billing: billingLine("quarter", renewing) },
  ];

  const H2 = "font-brand font-extrabold text-[32px] sm:text-[44px] leading-[1.05] tracking-tight";

  return (
    <main className="flex-1 bg-cream text-ink">
      <PublicNav />
      {!session?.user && <VisitorPremium plans={visitorPlans} checkout={checkout} gst={prices.currency === "INR"} currency={prices.currency} />}
      {session?.user && <section className="max-w-3xl mx-auto w-full px-4 sm:px-8 pt-12 sm:pt-20 pb-12 sm:pb-16 text-center rise">
        <p className="inline-flex items-center gap-2 bg-gold-soft text-sm font-bold px-3.5 py-1.5 rounded-full mb-6">
          <span className="w-2 h-2 rounded-full bg-gold-deep" aria-hidden="true" />
          Priced for your country
        </p>
        <h1 className="font-brand font-extrabold text-[40px] sm:text-[60px] leading-[1.02] tracking-tight">
          Start free. Upgrade when it&apos;s worth it.
        </h1>
        <p className="mt-5 text-slate text-lg max-w-xl mx-auto">
          Build, score and download one strong resume free. Premium unlocks every AI tool (fair use), every template and
          exports.
        </p>
      </section>}

      {session?.user && <section className="max-w-[1280px] mx-auto w-full px-4 sm:px-8 lg:px-14 pb-20 sm:pb-24">
        <ProPlanPicker
          plans={pickerPlans}
          templateCount={TEMPLATE_IDS.length}
          checkout={checkout}
          proUntil={subscribed || retrying ? null : proUntil}
          renewing={renewing}
          india={prices.currency === "INR"}
        >
          <Reveal className="bg-white border border-rule rounded-2xl p-7 flex flex-col h-full">
            <h2 className="font-brand font-extrabold text-2xl">Free</h2>
            <p className="mt-1 text-slate">For one strong resume.</p>
            <div className="mt-4 mb-8">
              <span className="font-brand font-extrabold text-[40px] leading-none">{prices.format(0)}</span>
              <span className="text-sm text-slate font-bold"> / forever</span>
            </div>
            <ul className="space-y-3 mb-8 flex-1">
              <FeatureLine included>1 resume, Classic and Modern templates</FeatureLine>
              <FeatureLine included>Live ATS score and resume score</FeatureLine>
              <FeatureLine included>Unlimited clean PDF downloads, no watermark</FeatureLine>
              <FeatureLine included>Job tracker for up to {FREE_TRACKED_JOBS} jobs</FeatureLine>
              <FeatureLine>AI tools come with Premium</FeatureLine>
            </ul>
            <Link
              href="/signup"
              className="flex items-center justify-center w-full min-h-12 rounded-full border border-ink font-bold"
            >
              Start free
            </Link>
          </Reveal>
        </ProPlanPicker>
        <p className="mt-8 text-center text-slate">
          {checkout === "closed"
            ? "Premium opens soon. Until then, everything in the free plan is yours to use."
            : checkout === "unavailable"
            ? "Premium can be bought from India for now. Everything in the free plan is yours to use."
            : "Secure payments by Razorpay. GST invoice on your dashboard after paying."}
          {prices.taxNote ? ` ${prices.taxNote}` : ""}
        </p>
        <PrivacyNote className="mt-3 text-center max-w-2xl mx-auto" />
        {isAdmin && (
          <div className="mt-14">
            <h2 className="font-brand font-extrabold text-2xl">All prices by country</h2>
            <p className="mt-1 mb-4 text-sm text-slate">
              Only you see this, as the admin. Visitors who aren&apos;t signed in see the price for the country they browse from (USA
              prices when it is unknown); signed-in people see their own country&apos;s row (yours is highlighted).
            </p>
            <RegionPriceTable highlight={viewerRegion} />
          </div>
        )}
      </section>}

      <section id="compare" className="bg-sand border-y border-rule scroll-mt-6">
        <div className="max-w-4xl mx-auto w-full px-4 sm:px-8 py-16 sm:py-20">
          <Reveal className="text-center mb-10">
            <h2 className={H2}>Compare plans</h2>
            <p className="mt-3 text-slate text-lg">Every feature, side by side.</p>
          </Reveal>
          <Reveal className="bg-white rounded-2xl border border-rule overflow-hidden">
            <table className="w-full text-left border-collapse text-[15px]">
              <thead>
                <tr className="border-b border-rule">
                  <th className="py-4 px-4 sm:px-6 w-1/2 font-extrabold">Feature</th>
                  <th className="py-4 px-3 text-center font-extrabold">Free</th>
                  <th className="py-4 px-3 text-center font-extrabold bg-gold-soft">Premium</th>
                </tr>
              </thead>
              <tbody>
                {COMPARISON.map((r) =>
                  // The AI Agent's fair-use limit depends on the price region.
                  r.feature.startsWith("AI Resume Agent") ? { ...r, pro: `Up to ${agentMonthlyCap(tier)} messages a month` } : r
                ).map((row) => (
                  <tr key={row.feature} className="border-b border-rule/60 last:border-0">
                    <td className="py-4 px-4 sm:px-6 font-bold">{row.feature}</td>
                    <td className="py-4 px-3 text-center text-slate">
                      {typeof row.free === "boolean" ? (row.free ? <Check /> : <Dash />) : row.free}
                    </td>
                    <td className="py-4 px-3 text-center font-bold bg-gold-soft/60">
                      {typeof row.pro === "boolean" ? (row.pro ? <Check /> : <Dash />) : row.pro}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Reveal>
        </div>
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

      <section className="max-w-[1280px] mx-auto w-full px-4 sm:px-8 lg:px-14 pb-16 sm:pb-24">
        <div className="relative overflow-hidden bg-brand-blue text-white rounded-2xl px-6 sm:px-14 py-14 sm:py-20 text-center">
          <span aria-hidden="true" className="absolute -left-10 -top-10 w-40 h-40 rounded-full bg-white/10" />
          <span aria-hidden="true" className="absolute -right-12 -bottom-16 w-56 h-56 rounded-full bg-gold/25" />
          <h2 className="relative font-brand font-extrabold text-[34px] sm:text-[52px] leading-[1.02] tracking-tight">
            Ready to write your next chapter?
          </h2>
          <Link
            href="/signup"
            className="relative mt-8 inline-flex items-center min-h-12 px-8 rounded-full bg-gold text-ink font-extrabold"
          >
            Create your free resume
          </Link>
        </div>
      </section>

      <Footer />
    </main>
  );
}

function Check() {
  return (
    <svg className="inline-block" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--brand-blue)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-label="Included">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function Dash() {
  return <span aria-label="Not included" className="text-slate/50">—</span>;
}

function FeatureLine({ children, included, dark }: { children: React.ReactNode; included?: boolean; dark?: boolean }) {
  return (
    <li className={`flex items-start gap-3 ${included ? "" : dark ? "text-white/40" : "text-slate/60"}`}>
      {included ? (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={dark ? "var(--gold)" : "var(--brand-blue)"} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 mt-[3px]">
          <path d="M20 6 9 17l-5-5" />
        </svg>
      ) : (
        <span aria-hidden="true" className="w-[18px] shrink-0 text-center">–</span>
      )}
      {children}
    </li>
  );
}
