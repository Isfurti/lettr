import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { OG_IMAGE } from "@/lib/og";
import { auth } from "@/lib/auth";
import { getUserById } from "@/lib/db";
import type { Plan } from "@/lib/limits";
import { SiteHeader } from "@/components/SiteHeader";
import { Footer } from "@/components/Footer";
import { TemplatesGrid } from "@/components/TemplatesGrid";
import { getCountryFromHeaders } from "@/lib/pricing-region";
import type { TemplateSampleId } from "@/lib/sample-resume";
import { isTemplateFree } from "@/lib/templates";
import { TEMPLATE_META } from "@/lib/template-meta";
import { getCategory, publishedCategories, templatesIn } from "@/lib/template-categories";
import { siteUrl } from "@/lib/site-url";
import { breadcrumbJsonLd, jsonLdString } from "@/lib/json-ld";

export function generateStaticParams() {
  return publishedCategories().map((c) => ({ category: c.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ category: string }> }): Promise<Metadata> {
  const { category } = await params;
  const c = getCategory(category);
  if (!c) return { title: "Templates | Lettr" };
  return {
    title: `${c.title} | Lettr`,
    description: c.description,
    alternates: { canonical: `/templates/${c.slug}` },
    openGraph: { images: [OG_IMAGE], title: `${c.title} | Lettr`, description: c.description, url: `/templates/${c.slug}` },
  };
}

export default async function TemplateCategoryPage({ params }: { params: Promise<{ category: string }> }) {
  const { category } = await params;
  const c = getCategory(category);
  if (!c) notFound();

  const session = await auth();
  let plan: Plan = "free";
  if (session?.user) {
    const user = await getUserById((session.user as { id: string }).id);
    plan = (user?.plan ?? "free") as Plan;
  }
  const country = getCountryFromHeaders(await headers());
  const initialSample: TemplateSampleId = country === "IN" ? "in" : country === "GB" ? "uk" : country ? "us" : "in";

  const ids = templatesIn(c);
  const templates = ids.map((id) => ({ id, ...TEMPLATE_META[id], free: isTemplateFree(id) }));
  const others = publishedCategories().filter((x) => x.slug !== c.slug);
  const jsonLd = breadcrumbJsonLd(siteUrl(), [
    { name: "Home", path: "/" },
    { name: "Templates", path: "/templates" },
    { name: c.label, path: `/templates/${c.slug}` },
  ]);

  return (
    <div className="flex-1 flex flex-col bg-cream text-ink">
      <SiteHeader signedIn={Boolean(session?.user)} />
      <main className={`flex-1 mx-auto w-full py-8 sm:py-12 ${session?.user ? "max-w-6xl px-4 sm:px-6" : "max-w-[1280px] px-4 sm:px-8 lg:px-14"}`}>
        <nav aria-label="Breadcrumb" className="text-sm text-slate mb-6">
          <Link href="/templates" className="font-bold text-brand-blue hover:underline inline-flex items-center min-h-10">
            ← All templates
          </Link>
        </nav>
        <div className="max-w-2xl mb-8">
          <h1 className="font-brand font-extrabold text-[28px] sm:text-[36px] leading-[1.08] tracking-tight">{c.h1}</h1>
          <p className="mt-3 text-base sm:text-lg text-slate leading-relaxed">{c.intro}</p>
          <p className="mt-3 text-sm text-slate">{templates.length} templates. Previews use made-up details; try any with your own.</p>
        </div>

        <TemplatesGrid
          key={`${c.slug}-${initialSample}`}
          templates={templates}
          hideFilters
          initialSample={initialSample}
          canUseAll={plan === "pro"}
          isLoggedIn={Boolean(session?.user)}
        />

        <section className="mt-16" aria-labelledby="more-cats">
          <h2 id="more-cats" className="font-brand font-extrabold text-[24px] tracking-tight mb-4">More ways to browse</h2>
          <ul className="flex flex-wrap gap-2">
            {others.map((o) => (
              <li key={o.slug}>
                <Link href={`/templates/${o.slug}`} className="inline-flex items-center min-h-10 px-4 rounded-full bg-white border border-rule hover:border-ink font-bold text-sm">
                  {o.label}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </main>
      {/* Signed in on a phone, the member bar floats over the bottom of the screen: leave it room under the footer. */}
      <div className={session?.user ? "bg-ink pb-24 sm:pb-0" : undefined}>
        <Footer />
      </div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(jsonLd) }} />
    </div>
  );
}
