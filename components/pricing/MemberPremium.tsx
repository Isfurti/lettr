import Link from "next/link";
import { FileText, MessagesSquare, PenLine } from "lucide-react";
import {
  ProCheckoutButton,
  type CheckoutState,
} from "@/components/ProCheckoutButton";
import { PrivacyNote } from "@/components/PrivacyNote";
import {
  PlanFootnote,
  type VisitorPlan,
} from "@/components/pricing/VisitorPremium";
import { FREE_SUGGESTED_PER_DAY } from "@/lib/limits";

/** What the signed-in member has, worked out on the server. */
export type MemberStatus =
  | { kind: "free" }
  /** Premium given by the Lettr team: nothing to buy, no end date. */
  | { kind: "comped" }
  /** Paid time that does not renew (a one-time pass). */
  | { kind: "pass"; until: string }
  /** A renewing plan. `plan` is monthly, quarter or the old yearly plan. */
  | { kind: "renewing"; plan: string | null; renewsOn: string | null }
  /** A renewal payment failed and is being retried. */
  | { kind: "retrying"; plan: string | null };

export type MemberPlan = VisitorPlan & {
  /** "Add 1 month": the button for someone whose Premium is still running. */
  addLabel: string;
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

const OUTLINE_BUTTON =
  "flex items-center justify-center w-full min-h-12 rounded-full border border-rule font-extrabold";

/** The line under a plan's price, for the plan the member is on. Null for any other plan. */
export function currentPlanNote(status: MemberStatus): string | null {
  if (status.kind === "renewing")
    return status.renewsOn
      ? `Renews on ${status.renewsOn}.`
      : "Renews automatically.";
  if (status.kind === "retrying")
    return "Your last payment did not go through.";
  return null;
}

/**
 * The top of /pricing for a signed-in member (designs 1 and 1b of the money pages): what Premium adds, then "Choose a plan" for a
 * Free member or "Your plan" for a Premium member, and what stays free. Server component, no state. A member on a renewing plan
 * sees that plan marked "Current plan" with a link to the plan section of the dashboard, where renewal is cancelled or a failed
 * payment is paid. Switching plans is not offered: there is no way to do it yet.
 */
export function MemberPremium({
  plans,
  checkout,
  gst,
  currency,
  status,
  renewing,
}: {
  plans: MemberPlan[];
  checkout: CheckoutState;
  /** True when the member's prices include GST (India). */
  gst: boolean;
  currency: string;
  status: MemberStatus;
  /** Whether a new plan renews on its own (Razorpay Subscriptions is on) or is a one-time pass. */
  renewing: boolean;
}) {
  const onPlan = status.kind === "renewing" || status.kind === "retrying";
  const currentId = onPlan ? status.plan : null;
  const hasCurrentCard = plans.some((p) => p.id === currentId);
  const isFree = status.kind === "free";

  return (
    <>
      <section className="max-w-[1000px] mx-auto w-full px-4 sm:px-8 pt-8 sm:pt-10">
        <div className="bg-ink text-white rounded-2xl px-6 sm:px-11 py-9 sm:py-10 rise">
          <p className="inline-block bg-gold text-ink text-[11px] font-bold px-3 py-1.5 rounded-full">
            Lettr Premium
          </p>
          <h1 className="mt-4 font-brand font-extrabold text-[34px] sm:text-[40px] leading-[1.1] max-w-[640px]">
            AI help for every application.
          </h1>
          <p className="mt-3 text-[#cfd8ea] text-base leading-relaxed max-w-[620px]">
            Resume tailoring, cover letters and interview practice, on top of
            everything that is already free.
          </p>
          <a
            href="#plans"
            className="mt-5 inline-flex items-center justify-center min-h-12 px-7 rounded-full bg-gold text-ink font-bold"
          >
            {isFree ? "See plans" : "See your plan"}
          </a>
        </div>
      </section>

      <section
        aria-labelledby="adds"
        className="max-w-[1000px] mx-auto w-full px-4 sm:px-8 pt-5"
      >
        <h2 id="adds" className="sr-only">
          What Premium adds
        </h2>
        <ul className="grid gap-3 sm:grid-cols-3">
          {FEATURES.map(({ Icon, title, text }) => (
            <li
              key={title}
              className="bg-white border border-rule rounded-2xl p-4 flex gap-3"
            >
              <span
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink text-gold"
                aria-hidden="true"
              >
                <Icon size={16} />
              </span>
              <div>
                <h3 className="font-bold text-[15px]">{title}</h3>
                <p className="mt-0.5 text-[13px] leading-relaxed text-slate">
                  {text}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section
        id="plans"
        className="max-w-[1000px] mx-auto w-full px-4 sm:px-8 pt-7 pb-6 scroll-mt-6"
      >
        <h2 className="font-brand font-extrabold text-2xl">
          {isFree ? "Choose a plan" : "Your plan"}
        </h2>

        {status.kind === "comped" && (
          <p className="mt-2 text-slate">
            You have Premium from the Lettr team.
          </p>
        )}
        {status.kind === "pass" && (
          <p className="mt-2 text-slate">
            You&apos;re on Premium until {status.until}.
            {checkout === "has-pro" && " You can pick a plan after that."}
            {checkout === "ready" && " Buying now adds the time after that."}
          </p>
        )}
        {onPlan && !hasCurrentCard && (
          <p className="mt-2 text-slate">
            You&apos;re on the {status.plan ?? "current"} plan.{" "}
            {status.kind === "renewing" && status.renewsOn
              ? `It renews on ${status.renewsOn}. `
              : ""}
            {status.kind === "retrying"
              ? "Your last payment did not go through. "
              : ""}
            <Link
              href="/dashboard#plan"
              className="inline-flex items-center min-h-11 font-bold text-brand-blue hover:underline"
            >
              Manage plan
            </Link>
          </p>
        )}

        <div className="mt-3 grid gap-3.5 sm:grid-cols-2">
          {plans.map((p) => {
            const current = currentId === p.id;
            return (
              <div
                key={p.id}
                className="bg-white border border-rule rounded-2xl p-[18px] flex flex-col"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-bold text-base">{p.title}</h3>
                  {current && (
                    <span className="bg-ink text-gold text-[11px] font-bold px-2.5 py-1 rounded-full">
                      Current plan
                    </span>
                  )}
                </div>
                <p className="mt-2.5 font-brand font-extrabold text-[30px] leading-none">
                  {p.price}
                  {gst && (
                    <span className="ml-1.5 font-sans text-[13px] font-bold text-slate">
                      incl. GST
                    </span>
                  )}
                </p>
                <p className="mt-1 mb-3.5 text-[13px] text-slate flex-1">
                  {(current && currentPlanNote(status)) || p.billing}
                </p>
                {current ? (
                  <Link href="/dashboard#plan" className={OUTLINE_BUTTON}>
                    Manage plan
                  </Link>
                ) : status.kind === "free" ? (
                  <ProCheckoutButton
                    plan={p.id}
                    state={checkout}
                    mode={renewing ? "auto" : "pass"}
                    label="Upgrade"
                  />
                ) : status.kind === "pass" ? (
                  <ProCheckoutButton
                    plan={p.id}
                    state={checkout}
                    mode={renewing ? "auto" : "pass"}
                    label={p.addLabel}
                  />
                ) : null}
              </div>
            );
          })}
        </div>
        <PlanFootnote checkout={checkout} gst={gst} currency={currency} />
        <PrivacyNote className="mt-3 text-center max-w-2xl mx-auto" />
      </section>

      <section className="max-w-[1000px] mx-auto w-full px-4 sm:px-8 pt-4 pb-16 sm:pb-20">
        <div className="bg-white border border-rule rounded-2xl px-[18px] py-4">
          <h2 className="font-bold text-[15px]">Free stays free</h2>
          <p className="mt-1.5 text-[13px] leading-relaxed text-slate">
            Job feed and search, {FREE_SUGGESTED_PER_DAY} suggested jobs a day,
            matching by skills, the job tracker, and job alerts.{" "}
            <Link
              href="/pricing/compare"
              className="font-bold text-brand-blue hover:underline"
            >
              Compare plans
            </Link>
          </p>
        </div>
      </section>
    </>
  );
}
