import { PublicNav } from "@/components/PublicNav";
import { Footer } from "@/components/Footer";

/** Shared frame for sign-in, sign-up and password pages: one centred card, as in the design. */
export function AuthShell({
  eyebrow,
  title,
  subtitle,
  children,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <>
      <PublicNav />
      <main className="flex-1 bg-cream text-ink px-4 py-10 sm:py-16 overflow-x-clip">
        <div className="max-w-[1120px] mx-auto">
          <div className="rise w-full max-w-[460px] mx-auto bg-white border border-rule rounded-2xl p-7 sm:p-10">
            {eyebrow && (
              <p className="text-sm font-extrabold uppercase tracking-[0.12em] text-brand-blue mb-2">
                {eyebrow}
              </p>
            )}
            <h1 className="font-brand font-extrabold text-[26px] sm:text-[30px] leading-tight tracking-tight">
              {title}
            </h1>
            {subtitle && <div className="mt-2 text-slate">{subtitle}</div>}
            <div className="mt-8">{children}</div>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}

/** A single centered card under the public nav, for short status pages (reset links, email verification). */
export function CardPage({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PublicNav />
      <main className="flex-1 bg-cream text-ink flex items-center justify-center px-4 py-14 sm:py-20">
        <div className="rise w-full max-w-[440px] bg-white border border-rule rounded-2xl p-7 sm:p-10">
          {children}
        </div>
      </main>
      <Footer />
    </>
  );
}
