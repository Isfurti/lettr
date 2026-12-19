import Link from "next/link";
import { FileText, MessagesSquare, PenLine } from "lucide-react";
import {
  ProCheckoutButton,
  type CheckoutState,
} from "@/components/ProCheckoutButton";
import { PrivacyNote } from "@/components/PrivacyNote";
import { FREE_SUGGESTED_PER_DAY } from "@/lib/limits";

export type VisitorPlan = {
  id: "monthly" | "quarter";
  title: string;
  /** "₹1,460" in the visitor's own currency. */
  price: string;
  /** What the plan bills, worded for a renewing plan or a one-time pass. */
  billing: string;
};

const FEATURES = [
  {
    Icon: FileText,
    title: "Tailor my resume",
    text: "Match your resume to a job's wording in a few clicks.",
  },
  {
    Icon: PenLine,
    title: "Cover letters",
    text: "Write a cover letter for a job from your resume.",
  },
  {
    Icon: MessagesSquare,
    title: "Interview practice",
    text: "Practise likely questions for the role you applied to.",
  },
] as const;

/** The billing line under a plan. Only a renewing plan can be cancelled, so a one-time pass says it does not renew. */
export function billingLine(
  plan: "monthly" | "quarter",
  renewing: boolean,
): string {
  const months = plan === "monthly" ? "month" : "3 months";
  return renewing
    ? `Billed every ${months}. Cancel any time.`
    : `Pay once for ${plan === "monthly" ? "1 month" : "3 months"}. No auto-renewal.`;
}

/**
 * The small print under the plan cards, the same for a visitor and a member: the currency, how long Premium lasts, the refund rule
 * of the refund policy, and why the buttons are off when Premium is not open yet or not open in this country.
 */
export function PlanFootnote({
  checkout,
  gst,
  currency,
}: {
  checkout: CheckoutState;
  gst: boolean;
  currency: string;
}) {
  return (
    <>
      <p className="mt-6 text-center text-sm text-slate">
        {currency === "USD"
          ? "Prices are in US dollars."
          : `Prices are in ${currency}${gst ? ", including GST" : ""}.`}{" "}
        Premium lasts until the end of the period you paid for. No refunds,
        except a charge made twice or by mistake. Tell us within 7 days.
      </p>
      {checkout === "closed" && (
        <p className="mt-2 text-center text-sm text-slate">
          Premium opens soon. Until then, everything in the free plan is yours
          to use.
        </p>
      )}
      {checkout === "unavailable" && (
        <p className="mt-2 text-center text-sm text-slate">
          Premium can be bought from India for now. Everything in the free plan
          is yours to use.
        </p>
      )}
    </>
  );
}

/**
 * The top of /pricing for someone who is not signed in: what Premium adds, two plans priced in the visitor's own currency, and
 * what stays free. Server component, no state. Each Upgrade button is the same one the page already used, so a visitor goes to
 * sign up and then comes back here, and when payments are not open it says so instead of sending anyone to sign up.
 */
export function VisitorPremium({
  plans,
  checkout,
  gst,
  currency,
}: {
  plans: VisitorPlan[];
  checkout: CheckoutState;
  /** True when the visitor's prices include GST (India). */
  gst: boolean;
  /** The currency the prices are in. */
  currency: string;
}) {
  return (
    <>
      <section className="max-w-3xl mx-auto w-full px-4 sm:px-8 pt-12 sm:pt-20 pb-10 sm:pb-12 text-center rise">
        <p className="inline-flex items-center gap-2 bg-gold-soft text-sm font-bold px-3.5 py-1.5 rounded-full mb-6">
          <span
            className="w-2 h-2 rounded-full bg-gold-deep"
            aria-hidden="true"
          />
          Lettr Premium
        </p>
        <h1 className="font-brand font-extrabold text-[40px] sm:text-[60px] leading-[1.02] tracking-tight">
          AI help for every application.
        </h1>
        <p className="mt-5 text-slate text-lg max-w-xl mx-auto">
          Resume tailoring, cover letters and interview practice, on top of
          everything that is already free.
        </p>
        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <a
            href="#plans"
            className="inline-flex items-center justify-center min-h-12 px-8 rounded-full bg-ink text-white font-extrabold"
          >
            See plans
          </a>
          <Link
            href="/signup"
            className="inline-flex items-center justify-center min-h-12 px-8 rounded-full border border-ink font-extrabold"
          >
            Start free
          </Link>
        </div>
      </section>

      <section
        aria-labelledby="adds"
        className="max-w-[1100px] mx-auto w-full px-4 sm:px-8 pb-12"
      >
        <h2 id="adds" className="sr-only">
          What Premium adds
        </h2>
        <ul className="grid gap-4 sm:grid-cols-3">
          {FEATURES.map(({ Icon, title, text }) => (
            <li
              key={title}
              className="bg-white border border-rule rounded-2xl p-6"
            >
              <span
                className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-gold-soft"
                aria-hidden="true"
              >
                <Icon size={20} />
              </span>
              <h2 className="mt-4 font-brand font-extrabold text-xl">
                {title}
              </h2>
              <p className="mt-1 text-slate">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section
        id="plans"
        className="max-w-3xl mx-auto w-full px-4 sm:px-8 pb-6 scroll-mt-6"
      >
        <h2 className="font-brand font-extrabold text-[28px] sm:text-[36px] leading-tight tracking-tight text-center">
          Choose a plan
        </h2>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {plans.map((p) => (
            <div
              key={p.id}
              className="bg-white border border-rule rounded-2xl p-6 flex flex-col"
            >
              <h3 className="font-brand font-extrabold text-xl">{p.title}</h3>
              <p className="mt-3 font-brand font-extrabold text-[36px] leading-none">
                {p.price}
              </p>
              {gst && (
                <p className="mt-1 text-sm font-bold text-slate">incl. GST</p>
              )}
              <p className="mt-3 mb-6 text-slate flex-1">{p.billing}</p>
              <ProCheckoutButton plan={p.id} state={checkout} label="Upgrade" />
            </div>
          ))}
        </div>
        <PlanFootnote checkout={checkout} gst={gst} currency={currency} />
        <PrivacyNote className="mt-3 text-center max-w-2xl mx-auto" />
      </section>

      <section className="max-w-3xl mx-auto w-full px-4 sm:px-8 pt-10 pb-20 sm:pb-24">
        <div className="bg-sand border border-rule rounded-2xl p-6 sm:p-8 text-center">
          <h2 className="font-brand font-extrabold text-2xl">
            Free stays free
          </h2>
          <p className="mt-2 text-slate">
            Job feed and search, {FREE_SUGGESTED_PER_DAY} suggested jobs a day,
            matching by skills, the job tracker, and job alerts.{" "}
            <Link
              href="/pricing/compare"
              className="inline-flex items-center min-h-11 font-bold text-brand-blue hover:underline"
            >
              Compare plans
            </Link>
          </p>
        </div>
      </section>
    </>
  );
}
