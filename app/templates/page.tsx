import { OG_IMAGE } from "@/lib/og";
import type { Metadata } from "next";
import { auth } from "@/lib/auth";
import { PublicNav } from "@/components/PublicNav";
import { Footer } from "@/components/Footer";
import { headers } from "next/headers";
import { TemplatesGrid } from "@/components/TemplatesGrid";
import { TemplatePicker } from "@/components/templates/TemplatePicker";
import { getCountryFromHeaders } from "@/lib/pricing-region";
import type { TemplateSampleId } from "@/lib/sample-resume";
import { TEMPLATE_IDS, isTemplateFree } from "@/lib/templates";
import { TEMPLATE_META } from "@/lib/template-meta";
import { publishedCategories } from "@/lib/template-categories";
import Link from "next/link";
import { getUserById } from "@/lib/db";
import type { Plan } from "@/lib/limits";

export const metadata: Metadata = {
  title: "ATS-Friendly Resume & CV Templates | Lettr",
  description:
    "20 resume and CV templates, one-column and two-column, from classic to modern. Choose A4 or US Letter, customise colours and fonts, then download as PDF or Word.",
  alternates: { canonical: "/templates" },
  openGraph: {
    images: [OG_IMAGE],
    title: "ATS-Friendly Resume & CV Templates | Lettr",
    description: "20 resume and CV templates, one-column and two-column. A4 or US Letter, PDF or Word.",
    url: "/templates",
  },
};

const TEMPLATES = TEMPLATE_IDS.map((id) => ({ id, ...TEMPLATE_META[id] }));

export default async function TemplatesPage({
  searchParams,
}: {
  searchParams: Promise<{ country?: string; for?: string }>;
}) {
  const { country: countryParam, for: forParam } = await searchParams;
  const session = await auth();

  let plan: Plan = "free";
  if (session?.user) {
    const user = await getUserById((session.user as { id: string }).id);
    plan = (user?.plan ?? "free") as Plan;
  }

  const freeCount = TEMPLATES.filter((t) => isTemplateFree(t.id)).length;

  // Previews start with a resume from the visitor's part of the world; they can switch.
  const country = getCountryFromHeaders(await headers());
  const fromVisitor: TemplateSampleId = country === "IN" ? "in" : country === "GB" ? "uk" : country ? "us" : "in";
  // ?country=in|us|uk (from the Templates menu) shows every template with that country's resume.
  const initialSample: TemplateSampleId =
    countryParam === "in" || countryParam === "us" || countryParam === "uk" ? countryParam : fromVisitor;
  // ?for=freshers puts the Fresher template first.
  const freshers = forParam === "freshers";
  const ordered = freshers ? [...TEMPLATES].sort((a, b) => Number(b.id === "fresher") - Number(a.id === "fresher")) : TEMPLATES;

  return (
    <div className="flex-1 flex flex-col bg-cream text-ink">
      <PublicNav />

      <main className="flex-1 max-w-[1280px] mx-auto w-full px-4 sm:px-8 lg:px-14 py-8 sm:py-12">
        <div className="max-w-2xl mb-8 rise">
          <p className="text-sm font-extrabold uppercase tracking-[0.12em] text-brand-blue mb-3">
            {freshers ? "Templates for freshers" : "Templates"}
          </p>
          <h1 className="font-brand font-extrabold text-[30px] sm:text-[40px] leading-[1.08] tracking-tight">
            Look the part. Pick a template.
          </h1>
          <p className="mt-3 text-base sm:text-lg text-slate leading-relaxed">
            {TEMPLATES.length} layouts, all built on the same structure hiring software can read.{" "}
            <strong className="text-ink">Classic and Modern are free</strong>; the other {TEMPLATES.length - freeCount} come
            with Premium. Try any of them with your own details before you decide.
          </p>
        </div>

        <ul className="flex flex-wrap gap-2 mb-8" aria-label="Browse templates by type">
          {publishedCategories().map((c) => (
            <li key={c.slug}>
              <Link href={`/templates/${c.slug}`} className="inline-flex items-center min-h-10 px-4 rounded-full bg-white border border-rule hover:border-ink font-bold text-sm">
                {c.label}
              </Link>
            </li>
          ))}
        </ul>

        <TemplatePicker
          names={Object.fromEntries(TEMPLATES.map((t) => [t.id, t.name]))}
          free={Object.fromEntries(TEMPLATES.map((t) => [t.id, isTemplateFree(t.id)]))}
        />

        <TemplatesGrid
          key={`${initialSample}-${freshers}`}
          templates={ordered.map((t) => ({ ...t, free: isTemplateFree(t.id) }))}
          initialSample={initialSample}
          canUseAll={plan === "pro"}
          isLoggedIn={Boolean(session?.user)}
        />
      </main>
      <Footer />
    </div>
  );
}
