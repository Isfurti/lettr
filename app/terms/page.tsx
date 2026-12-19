import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, type LegalSection } from "@/components/LegalPage";
import { COMPANY, SELLER, operatorName } from "@/lib/company";
import { PLAN_LIMITS } from "@/lib/limits";
import { subscriptionsEnabled } from "@/lib/razorpay";

/** Once Razorpay Subscriptions is on, every plan renews automatically. */
const RENEWING = subscriptionsEnabled();

export const metadata: Metadata = {
  title: "Terms of Service | Lettr",
  description: "The terms that govern your use of Lettr, the AI resume builder.",
  alternates: { canonical: "/terms" },
  robots: { index: true, follow: true },
};

// Until Lettr has a public email address, people reach us through the help page.
const mail = COMPANY.contactEmail ? (
  <a href={`mailto:${COMPANY.contactEmail}`}>{COMPANY.contactEmail}</a>
) : (
  <Link href={COMPANY.contactUrl}>our help page</Link>
);
const owner = operatorName();

const SECTIONS: LegalSection[] = [
  {
    id: "who",
    title: "Who we are",
    body: (
      <>
        <p>
          {SELLER ? (
            <>
              Lettr is a product of <strong>{SELLER.legalName}</strong>, a company registered in India (&quot;Lettr&quot;, &quot;we&quot;, &quot;us&quot;).
            </>
          ) : (
            <>Lettr (&quot;Lettr&quot;, &quot;we&quot;, &quot;us&quot;) is an online resume builder made in India.</>
          )}
        </p>
        <p>
          These terms apply to the Lettr website and app. By creating an account or using Lettr, you agree to them. If you
          don&apos;t agree, please don&apos;t use Lettr.
        </p>
      </>
    ),
  },
  {
    id: "eligibility",
    title: "Who can use Lettr",
    body: (
      <>
        <p>
          You must be at least 16 years old to create an account. If you are 16 or 17, your profile page stays hidden from other members until you turn 18. You can try parts of Lettr without an account, such as
          the builder.
        </p>
        <p>
          Keep your login details safe. You&apos;re responsible for what happens in your account. Tell us through {mail} if you
          think someone else has used it.
        </p>
      </>
    ),
  },
  {
    id: "service",
    title: "What Lettr does",
    body: (
      <>
        <p>
          Lettr helps you write, score and format resumes, compare them with job posts, and write cover and resignation
          letters. Lettr is a writing tool. It is not a recruiter or a job board, and it can&apos;t promise you an interview
          or a job.
        </p>
        <p>
          We keep improving Lettr, so features, templates and limits may change. If a change takes away something
          important that you&apos;ve paid for, we&apos;ll tell you first.
        </p>
      </>
    ),
  },
  {
    id: "your-content",
    title: "Your content",
    body: (
      <>
        <p>
          You own your resumes, letters and anything else you write or upload. You give us permission to store and process
          that content only so we can run Lettr for you: saving it, showing previews, creating PDFs and Word files, and
          sending the relevant text to our AI provider when you use an AI feature.
        </p>
        <p>
          You&apos;re responsible for what you put in your resume. Only include true information about yourself and content
          you have the right to use.
        </p>
      </>
    ),
  },
  {
    id: "ai",
    title: "AI suggestions",
    body: (
      <>
        <p>
          AI features suggest wording. They can make mistakes. When a number would help but you haven&apos;t given one,
          Lettr leaves a blank like [X]% for you to fill in. Always check suggestions before you use them. You are
          responsible for the final resume or letter you send to anyone.
        </p>
        <p>
          The resume score, job match and reading checks are guides to help you improve. Employers and their hiring
          software use their own rules, which we don&apos;t control.
        </p>
      </>
    ),
  },
  {
    id: "plans",
    title: "Plans, prices and GST",
    body: (
      <>
        <p>
          The Free plan includes {PLAN_LIMITS.free.maxResumes} resume, the Classic and Modern templates and the ATS score. PDF
          downloads are unlimited and free of any Lettr branding. The AI features, including importing a resume and the resume
          checker, are part of Premium only. Premium unlocks the rest.{" "}
          {RENEWING
            ? "Premium is sold as plans that renew automatically every month or every 3 months"
            : "Premium is sold as one-time passes for 1 or 3 months"}
          , with prices shown on our <Link href="/pricing">pricing page</Link>.
        </p>
        <p>
          The free plan is one per person, not per account. Creating extra accounts to get more free use isn&apos;t
          allowed; we may match accounts by email address and browser to apply this. From 18 December 2026 the AI features are
          part of Premium for every account, including free accounts created before 7 October 2026.
        </p>
        {RENEWING ? (
          <p>
            Prices are set for your country. Prices in Indian rupees include GST. Your plan renews automatically: you&apos;re
            charged the price shown at checkout at the start of each period (every month or every 3 months)
            until you cancel, and we email you 3 days before each renewal. You can cancel any time from your dashboard;
            you won&apos;t be charged again and Premium runs until the end of the time you&apos;ve paid for. If a renewal
            can&apos;t be charged, Razorpay retries it over the next few days, and Premium ends if it still fails. One-time
            passes bought earlier run until their end date as before. Premium is switched on straight after payment.
          </p>
        ) : (
          <p>
            Prices are set for your country. Prices in Indian rupees include GST. Each pass is a single payment and does not
            renew automatically: Premium ends at the end of the time you paid for, and we email you a few days before. If you
            buy another pass while Premium is still running, the new time is added after your current end date. Premium is switched
            on straight after payment.
          </p>
        )}
        <p>
          Payments are handled by Razorpay; we don&apos;t see or store your full card, UPI or bank
          details.
        </p>
        <p>
          For payments in India we issue a GST invoice{SELLER ? ` in the name of ${SELLER.legalName}` : ""}, which you can
          download from your dashboard. Business customers who need their GSTIN on the invoice can write to us within 7
          days of paying.
        </p>
        <p>
          If we change our prices, the change never affects a pass you have already bought.
        </p>
      </>
    ),
  },
  {
    id: "cancel-refunds",
    title: "Cancelling and refunds",
    body: (
      <>
        {RENEWING ? (
          <p>
            You can cancel any time from your dashboard. You won&apos;t be charged again, and you keep Premium until the end
            of the time you paid for. One-time passes bought earlier don&apos;t renew, so there is nothing to cancel on them.
          </p>
        ) : (
          <p>
            Passes don&apos;t renew, so there is nothing to cancel and you won&apos;t be charged again unless you buy another
            pass. You keep Premium until the end of the time you paid for.
          </p>
        )}
        <p>
          Payments are not refundable for time already started, except where the law requires it or where we made a
          mistake. If you were charged twice or charged in error, contact us through {mail} within 7 days and we&apos;ll refund it.
          Approved refunds go back to the original payment method within 5–7 working days.
        </p>
      </>
    ),
  },
  {
    id: "fair-use",
    title: "Fair use",
    body: (
      <>
        <p>
          &quot;Unlimited&quot; Premium features are for one person&apos;s normal job search. AI features have daily fair-use
          limits on every plan, and some also have a monthly limit (for example, AI Resume Agent messages). Daily limits
          reset at midnight India time and are shown in the app when you reach them. Please don&apos;t:
        </p>
        <ul>
          <li>share your account, or resell or automate Lettr;</li>
          <li>use the AI features for things unrelated to careers and job applications;</li>
          <li>create false credentials, impersonate someone, or upload someone else&apos;s data without permission;</li>
          <li>try to break, overload or copy Lettr, or get around its limits.</li>
        </ul>
        <p>
          To keep Lettr fast and affordable for everyone, we may slow down or limit unusually heavy AI use, and we may
          suspend accounts that break these rules.
        </p>
      </>
    ),
  },
  {
    id: "our-content",
    title: "Lettr's templates and content",
    body: (
      <p>
        The Lettr app, templates, designs, example resumes and brand belong to {owner}. You can use them to
        create and send your own resumes and letters, including PDFs you download. You can&apos;t copy or resell the
        templates or the app itself. The example resumes are made-up people and are there to show style only.
      </p>
    ),
  },
  {
    id: "ending",
    title: "Ending your account",
    body: (
      <>
        <p>
          You can delete your account at any time from your dashboard. This deletes your resumes too, and can&apos;t be
          undone.
        </p>
        <p>
          We may suspend or close an account that breaks these terms or the law, or if we have to stop offering Lettr.
          Where we reasonably can, we&apos;ll warn you first and give you time to download your resumes.
        </p>
      </>
    ),
  },
  {
    id: "liability",
    title: "Our responsibility to you",
    body: (
      <>
        <p>
          We work hard to keep Lettr available and accurate, but it is provided &quot;as is&quot;. We don&apos;t guarantee
          it will always be available or free of errors.
        </p>
        <p>
          As far as the law allows, we aren&apos;t responsible for indirect losses, such as a missed job opportunity, and
          our total responsibility to you is limited to the amount you paid us in the 12 months before the problem. Nothing
          in these terms limits rights you have under Indian consumer law that can&apos;t be limited.
        </p>
      </>
    ),
  },
  {
    id: "law",
    title: "Law and disputes",
    body: (
      <p>
        These terms are governed by the laws of India. If we can&apos;t sort out a problem together, the courts
        {SELLER ? ` at ${SELLER.city}, ${SELLER.state}` : " of India"} will have jurisdiction, without affecting any right you
        have to go to a consumer forum where you live.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to these terms",
    body: (
      <p>
        We may update these terms as Lettr changes. We&apos;ll update the date at the top, and tell you by email or in the
        app before any important change affects you.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Contact and grievances",
    body: (
      <>
        <p>
          Questions or complaints: {COMPANY.contactEmail ? <>email {mail} or use our <Link href="/support">help page</Link></> : <>write to us through {mail}</>}.
        </p>
        <p>
          We acknowledge complaints within 48 hours and aim to resolve them within one month.
        </p>
      </>
    ),
  },
];

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      updated="19 December 2026"
      intro={<p>The rules for using Lettr, in plain language. Please read them before you sign up or pay.</p>}
      sections={SECTIONS}
    />
  );
}
