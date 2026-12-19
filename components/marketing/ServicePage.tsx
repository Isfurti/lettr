import Image from "next/image";
import Link from "next/link";
import { SiteHeader } from "@/components/SiteHeader";
import { Footer } from "@/components/Footer";
import { jsonLdString } from "@/lib/json-ld";
import { ServicesList } from "@/components/services/ServicesList";

/**
 * The layout for the public service pages (ATS checker, cover letters, interview practice, and so on).
 * It matches the member pages and the pricing pages: the same header, a navy hero card, white rounded cards with a
 * `border-rule` edge, and a navy closing card. No prices are shown here; plan details live on /pricing.
 */

// The page is a left column of services (from laptop width up) and the content beside it. The sections inside the content
// need no side padding of their own. `wide` (the checker) lets the content use all the room the column leaves.
const FRAME = "max-w-[1280px] mx-auto w-full px-4 sm:px-8";
const CONTENT = "max-w-[900px]";

export const SERVICE_PRIMARY =
  "inline-flex items-center justify-center min-h-12 px-7 rounded-full bg-gold text-ink font-bold";
export const SERVICE_SECONDARY =
  "inline-flex items-center justify-center min-h-12 px-6 rounded-full border border-white/40 text-white font-bold hover:bg-white hover:text-ink transition-colors";
export const SERVICE_LINK =
  "inline-flex items-center min-h-11 font-bold text-brand-blue hover:underline";

const COLUMN_LINK =
  "block rounded-xl px-3 py-2 min-h-11 hover:bg-brand-blue-soft aria-[current=page]:bg-ink aria-[current=page]:text-white";

/**
 * The left column: every service, with the page you are on marked. From laptop width (1024px) up it sits beside the page; on a phone it
 * collapses into a "Services" row under the header that opens in place (a native disclosure, so it needs no script).
 * `showPremium` puts a "Premium" tag on the AI services for visitors and free members.
 */
export function ServicesColumn({
  current,
  showPremium,
}: {
  current?: string;
  showPremium: boolean;
}) {
  const list = (
    <ServicesList
      showPremium={showPremium}
      compact
      publicLinks
      current={current}
      linkClassName={COLUMN_LINK}
    />
  );
  return (
    <>
      <details className="group lg:hidden mb-4 bg-white border border-rule rounded-2xl">
        <summary className="cursor-pointer list-none flex items-center justify-between gap-3 min-h-12 px-4 font-bold [&::-webkit-details-marker]:hidden">
          Services
          <span
            aria-hidden="true"
            className="text-brand-blue text-xl font-extrabold"
          >
            +
          </span>
        </summary>
        <nav aria-label="Services" className="px-2 pb-3">
          {list}
        </nav>
      </details>
      <nav
        aria-label="Services"
        className="hidden lg:block w-56 shrink-0 self-start bg-white border border-rule rounded-2xl p-3"
      >
        <p className="px-3 pt-1 pb-2 text-[11px] font-extrabold uppercase tracking-wider text-ink-soft">
          Services
        </p>
        {list}
      </nav>
    </>
  );
}

export function ServicePage({
  signedIn,
  eyebrow,
  title,
  intro,
  actions,
  note,
  wide,
  current,
  showPremium,
  jsonLd,
  children,
  footer,
}: {
  signedIn: boolean;
  /** The gold pill above the title, for example "Premium tool". */
  eyebrow: string;
  title: string;
  intro: React.ReactNode;
  /** Buttons inside the hero. Use SERVICE_PRIMARY and SERVICE_SECONDARY. */
  actions?: React.ReactNode;
  /** A small line inside the hero, for example what a free account can do. */
  note?: React.ReactNode;
  /** The checker has a wide tool, so its content uses all the room beside the column. */
  wide?: boolean;
  /** The public path of this page, for example "/job-tracker", so the column can mark it. */
  current?: string;
  /** False for a Premium member: no "Premium" tags in the column. Visitors and free members see them. Required so a page cannot forget it. */
  showPremium: boolean;
  jsonLd?: object | object[];
  children: React.ReactNode;
  /** Extra markup after the footer, for example the phone sign-up bar. */
  footer?: React.ReactNode;
}) {
  return (
    <div className="flex-1 flex flex-col bg-cream text-ink">
      <SiteHeader signedIn={signedIn} />
      <main
        className={`flex-1 ${FRAME} pt-6 sm:pt-10 pb-14 sm:pb-20 lg:flex lg:gap-8`}
      >
        <ServicesColumn current={current} showPremium={showPremium} />
        <div className={`min-w-0 flex-1 ${wide ? "" : CONTENT}`}>
          <section>
            <div className="bg-ink text-white rounded-2xl px-6 sm:px-11 py-9 sm:py-11 rise">
              <p className="inline-block bg-gold text-ink text-[11px] font-bold px-3 py-1.5 rounded-full">
                {eyebrow}
              </p>
              <h1 className="mt-4 font-brand font-extrabold text-[34px] sm:text-[48px] leading-[1.06] max-w-[720px]">
                {title}
              </h1>
              <div className="mt-3 text-[#cfd8ea] text-base sm:text-lg leading-relaxed max-w-[640px]">
                {intro}
              </div>
              {actions && (
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  {actions}
                </div>
              )}
              {note && (
                <p className="mt-4 text-sm text-[#cfd8ea] max-w-[620px]">
                  {note}
                </p>
              )}
            </div>
          </section>
          {children}
        </div>
      </main>
      {/* Signed in on a phone, the member bar floats over the bottom of the screen: leave it room under the footer. */}
      <div className={signedIn ? "bg-ink pb-24 sm:pb-0" : undefined}>
        <Footer />
      </div>
      {footer}
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLdString(jsonLd) }}
        />
      )}
    </div>
  );
}

/** A block of the page with an optional heading. */
export function ServiceSection({
  title,
  intro,
  id,
  children,
}: {
  title?: string;
  intro?: React.ReactNode;
  id?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="mt-10 sm:mt-14 scroll-mt-6">
      {title && (
        <h2 className="font-brand font-extrabold text-[26px] sm:text-[32px] leading-[1.1] tracking-tight">
          {title}
        </h2>
      )}
      {intro && (
        <div className="mt-2 text-slate leading-relaxed max-w-2xl">{intro}</div>
      )}
      <div className={title || intro ? "mt-6" : ""}>{children}</div>
    </section>
  );
}

/** A white card. */
export function ServiceCard({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`bg-white border border-rule rounded-2xl p-5 ${className}`}>
      {children}
    </div>
  );
}

/** The screenshot of the tool, in a white card. */
export function ServiceShot({ src, alt }: { src: string; alt: string }) {
  return (
    <div className="bg-white border border-rule rounded-2xl p-2 sm:p-3">
      <Image
        src={src}
        alt={alt}
        width={1400}
        height={1000}
        preload
        className="w-full h-auto rounded-xl"
      />
    </div>
  );
}

/** Numbered steps as cards. */
export function ServiceSteps({ steps }: { steps: { t: string; b: string }[] }) {
  return (
    <ol className="grid md:grid-cols-3 gap-4">
      {steps.map((s, i) => (
        <li
          key={s.t}
          className="bg-white border border-rule rounded-2xl p-5 flex gap-4"
        >
          <span className="w-9 h-9 shrink-0 rounded-full bg-ink text-gold font-brand font-extrabold flex items-center justify-center">
            {i + 1}
          </span>
          <div>
            <p className="font-bold">{s.t}</p>
            <p className="mt-1 text-slate leading-relaxed">{s.b}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Questions as cards. Each card opens on tap. */
export function ServiceFaq({ items }: { items: { q: string; a: string }[] }) {
  return (
    <div className="flex flex-col gap-3">
      {items.map((f) => (
        <details
          key={f.q}
          className="group bg-white rounded-2xl border border-rule open:border-ink transition-colors"
        >
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 min-h-14 px-5 py-4 font-bold text-lg [&::-webkit-details-marker]:hidden">
            {f.q}
            <span
              aria-hidden="true"
              className="shrink-0 w-8 h-8 rounded-full bg-brand-blue-soft text-brand-blue flex items-center justify-center text-xl font-extrabold transition-transform group-open:rotate-45"
            >
              +
            </span>
          </summary>
          <p className="px-5 pb-5 -mt-1 text-slate leading-relaxed">{f.a}</p>
        </details>
      ))}
    </div>
  );
}

/** One line that points to the Free and Premium comparison. */
export function ServiceCompareLine() {
  return (
    <ServiceSection>
      <p className="bg-gold-soft rounded-2xl px-5 py-4 text-[15px]">
        Not sure what is free and what is Premium?{" "}
        <Link
          href="/pricing/compare"
          className="font-bold text-brand-blue hover:underline"
        >
          Compare Free and Premium
        </Link>
        .
      </p>
    </ServiceSection>
  );
}

/** The navy closing card. */
export function ServiceClose({
  title,
  text,
  href,
  label,
}: {
  title: string;
  text: string;
  href: string;
  label: string;
}) {
  return (
    <section className="mt-10 sm:mt-14">
      <div className="bg-ink text-white rounded-2xl px-6 sm:px-11 py-9 sm:py-11 text-center">
        <h2 className="font-brand font-extrabold text-[26px] sm:text-[34px] leading-[1.1]">
          {title}
        </h2>
        <p className="mt-3 text-[#cfd8ea] text-base sm:text-lg max-w-xl mx-auto">
          {text}
        </p>
        <Link href={href} className={`mt-6 ${SERVICE_PRIMARY}`}>
          {label}
        </Link>
      </div>
    </section>
  );
}
