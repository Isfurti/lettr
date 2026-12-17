import Link from "next/link";
import { Logo } from "@/components/Logo";
import { COMPANY, SELLER, sentenceEnd } from "@/lib/company";
import { CookieSettingsLink } from "@/components/Analytics";
import { TAGLINE } from "@/lib/tagline";

const COLUMNS = [
  {
    title: "Product",
    links: [
      { href: "/builder/new", label: "Resume builder" },
      { href: "/resume-checker", label: "Free ATS checker" },
      { href: "/resume-builder-for-freshers", label: "Resume builder for freshers" },
      { href: "/cv-builder", label: "CV builder (UK & Europe)" },
      { href: "/resume-builder", label: "Resume builder by country" },
      { href: "/templates", label: "Templates" },
      { href: "/examples", label: "Resume examples" },
      { href: "/tools/bullet-writer", label: "Bullet point writer" },
      { href: "/tools/cover-letter-writer", label: "Cover letter writer" },
      { href: "/linkedin-optimizer", label: "LinkedIn optimizer" },
      { href: "/tools/naukri-profile-review", label: "Naukri profile review" },
      { href: "/interview-practice", label: "Interview practice" },
      { href: "/resignation-letters", label: "Resignation letter writer" },
      { href: "/job-tracker", label: "Job application tracker" },
      { href: "/pricing", label: "Pricing" },
    ],
  },
  {
    title: "Company",
    links: [
      { href: "/about", label: "About" },
      { href: "/guides", label: "Guides" },
      { href: "/whats-new", label: "What's new" },
      { href: "/reviews", label: "Reviews" },
      { href: "/support", label: "Support" },
      { href: "/privacy", label: "Privacy policy" },
      { href: "/terms", label: "Terms of service" },
      { href: "/refund-policy", label: "Refund policy" },
      { href: "/delivery-policy", label: "Delivery policy" },
    ],
  },
  {
    title: "Account",
    links: [
      { href: "/login", label: "Sign in" },
      { href: "/signup", label: "Create account" },
    ],
  },
];

/** The one site footer - used on every public page so links and labels never drift apart. */
export function Footer() {
  return (
    <footer className="bg-ink text-[#cfd8ea]">
      <div className="max-w-[1280px] mx-auto w-full px-4 sm:px-8 lg:px-14 py-12 grid grid-cols-2 sm:grid-cols-4 gap-8">
        <div className="col-span-2 sm:col-span-1 flex flex-col gap-3">
          <Logo dark />
          <p className="text-sm text-gold font-bold">{TAGLINE}</p>
        </div>
        {COLUMNS.map((col) => (
          <div key={col.title}>
            <p className="text-sm font-bold mb-2 text-white">{col.title}</p>
            <div className="flex flex-col text-[15px] text-[#cfd8ea]">
              {col.links.map((l) => (
                <Link key={l.href} href={l.href} className="py-1.5 hover:text-gold transition-colors">
                  {l.label}
                </Link>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="border-t border-white/15">
        <div className="max-w-[1280px] mx-auto w-full px-4 sm:px-8 lg:px-14 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#cfd8ea]">
          <p>
            © {new Date().getFullYear()} Lettr
            {SELLER && (
              <>
                {" "}is a product of{" "}
                {SELLER.website ? (
                  <a href={SELLER.website} className="font-bold text-white underline underline-offset-2 hover:text-gold">
                    {SELLER.legalName}
                  </a>
                ) : (
                  <span className="font-bold text-white">{SELLER.legalName}</span>
                )}
              </>
            )}
            {sentenceEnd(SELLER?.legalName)}
          </p>
          <div className="flex items-center gap-5">
            <CookieSettingsLink className="inline-flex items-center min-h-10 hover:text-gold" />
            {COMPANY.contactEmail ? (
              <a href={`mailto:${COMPANY.contactEmail}`} className="inline-flex items-center min-h-10 font-bold hover:text-gold">
                {COMPANY.contactEmail}
              </a>
            ) : (
              <Link href={COMPANY.contactUrl} className="inline-flex items-center min-h-10 font-bold hover:text-gold">
                Contact us
              </Link>
            )}
          </div>
        </div>
      </div>
    </footer>
  );
}
