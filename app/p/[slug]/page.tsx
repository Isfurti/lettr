import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { loadProfile, type SharedResume } from "@/lib/member-profile";
import { getOwnCard } from "@/lib/own-card";
import { profileContinue } from "@/lib/after-sign-in";
import { checkViewer } from "@/lib/profile-viewer";
import { isAdminEmail } from "@/lib/admin-auth";
import { MemberMenu } from "@/components/profile/MemberMenu";
import { MemberTopBar } from "@/components/profile/MemberTopBar";
import { ReportProfileButton } from "@/components/profile/ReportProfileButton";

// Depends on who is looking, so it is never prepared at build time or shared between viewers.
export const dynamic = "force-dynamic";

// Never indexed: this meta tag, the X-Robots-Tag header from next.config.ts, and no entry in the sitemap.
export const metadata: Metadata = {
  title: "Member profile | Lettr",
  robots: { index: false, follow: false, nocache: true, noarchive: true },
};

type Props = { params: Promise<{ slug: string }> };

const Section = ({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) => (
  <section className="mt-3 bg-white border border-rule rounded-2xl p-5">
    <h2 className="text-xs font-bold uppercase tracking-[0.08em] text-ink-soft mb-2">
      {title}
    </h2>
    {children}
  </section>
);

const dates = (a?: string, b?: string) =>
  [a, b].filter((x) => x && x.trim()).join(" – ");

function Bullets({ items }: { items: string[] }) {
  const list = items.filter((b) => b.trim());
  if (!list.length) return null;
  return (
    <ul className="mt-1.5 list-disc pl-5 space-y-1 text-[15px]">
      {list.map((b, i) => (
        <li key={i}>{b}</li>
      ))}
    </ul>
  );
}

function ResumeBody({ r }: { r: SharedResume }) {
  const exp = r.experience.filter((e) => e.role.trim() || e.company.trim());
  const edu = r.education.filter((e) => e.school.trim() || e.degree.trim());
  const projects = (r.projects ?? []).filter(
    (p) => p.name.trim() || p.description.trim(),
  );
  const certs = (r.certifications ?? []).filter((c) => c.name.trim());
  const languages = (r.languages ?? []).filter((l) => l.trim());
  const achievements = (r.achievements ?? []).filter((a) => a.trim());
  const custom = (r.customSections ?? []).filter(
    (s) => s.heading.trim() && s.items.length,
  );
  return (
    <>
      {r.summary.trim() && (
        <Section title="Summary">
          <p className="whitespace-pre-wrap text-[15px]">{r.summary}</p>
        </Section>
      )}
      {exp.length > 0 && (
        <Section title="Experience">
          <div className="space-y-5">
            {exp.map((e) => (
              <div key={e.id}>
                <p className="font-bold">{e.role}</p>
                <p className="text-sm text-ink-soft">
                  {[e.company, e.location, dates(e.startDate, e.endDate)]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <Bullets items={e.bullets} />
              </div>
            ))}
          </div>
        </Section>
      )}
      {edu.length > 0 && (
        <Section title="Education">
          <div className="space-y-3">
            {edu.map((e) => (
              <div key={e.id}>
                <p className="font-bold">{e.degree || e.school}</p>
                <p className="text-sm text-ink-soft">
                  {[
                    e.degree ? e.school : "",
                    dates(e.startDate, e.endDate),
                    e.grade,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
            ))}
          </div>
        </Section>
      )}
      {r.skills.filter((s) => s.trim()).length > 0 && (
        <Section title="Skills">
          <ul className="flex flex-wrap gap-2">
            {r.skills
              .filter((s) => s.trim())
              .map((s, i) => (
                <li
                  key={i}
                  className="bg-brand-blue-soft text-brand-blue rounded-lg px-2.5 py-1 text-xs font-bold"
                >
                  {s}
                </li>
              ))}
          </ul>
        </Section>
      )}
      {projects.length > 0 && (
        <Section title="Projects">
          <div className="space-y-4">
            {projects.map((p) => (
              <div key={p.id}>
                <p className="font-bold">
                  {p.name}
                  {p.link ? (
                    <>
                      {" · "}
                      <a
                        href={p.link}
                        rel="nofollow noopener noreferrer"
                        target="_blank"
                        className="font-normal underline"
                      >
                        {p.link}
                      </a>
                    </>
                  ) : null}
                </p>
                {p.tech && <p className="text-sm text-ink-soft">{p.tech}</p>}
                {p.description.trim() && (
                  <p className="text-[15px] mt-1 whitespace-pre-wrap">
                    {p.description}
                  </p>
                )}
                <Bullets items={p.bullets ?? []} />
              </div>
            ))}
          </div>
        </Section>
      )}
      {certs.length > 0 && (
        <Section title="Certifications">
          <ul className="space-y-1 text-[15px]">
            {certs.map((c) => (
              <li key={c.id}>
                {[c.name, c.issuer, c.date].filter(Boolean).join(" · ")}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {languages.length > 0 && (
        <Section title="Languages">
          <p className="text-[15px]">{languages.join(", ")}</p>
        </Section>
      )}
      {achievements.length > 0 && (
        <Section title="Achievements">
          <Bullets items={achievements} />
        </Section>
      )}
      {custom.map((s) => (
        <Section key={s.id} title={s.heading}>
          <div className="space-y-4">
            {s.items.map((i) => (
              <div key={i.id}>
                <p className="font-bold">{i.title}</p>
                <p className="text-sm text-ink-soft">
                  {[i.subtitle, dates(i.startDate, i.endDate)]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <Bullets items={i.bullets} />
              </div>
            ))}
          </div>
        </Section>
      ))}
    </>
  );
}

const Notice = ({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) => (
  <main className="flex-1 bg-cream text-ink px-4 py-20">
    <div className="max-w-md mx-auto bg-white border border-rule rounded-2xl p-8 text-center">
      <h1 className="font-brand font-extrabold text-2xl mb-2">{title}</h1>
      <div className="text-ink-soft text-[15px]">{children}</div>
    </div>
  </main>
);

const WHY: Record<string, string> = {
  hidden: "You've hidden this profile, so nobody else can see it.",
  taken_down:
    "This profile was taken down after a report. Contact support if you think that was a mistake.",
  no_resume:
    "The resume behind this profile was deleted, so the profile is hidden. Pick another resume in your profile settings.",
  under_18:
    "Profiles are shown to other members only from age 18, so yours is hidden for now.",
  not_yet: "This profile is not visible to other members yet.",
};

export default async function MemberProfilePage({ params }: Props) {
  const { slug } = await params;
  const viewer = await checkViewer("profile-view");
  if (viewer.kind === "signed_out") {
    const next = profileContinue(slug);
    redirect(next ? `/login?continue=${encodeURIComponent(next)}` : "/login");
  }
  if (viewer.kind === "unverified") {
    return (
      <Notice title="Verify your email first">
        Profiles are for members with a verified email.{" "}
        <Link href="/dashboard" className="underline font-bold">
          Go to your dashboard
        </Link>{" "}
        to verify yours.
      </Notice>
    );
  }
  if (viewer.kind === "limited") {
    return (
      <Notice title="Please slow down">
        You&apos;ve opened a lot of profiles in the last hour. Try again a
        little later.
      </Notice>
    );
  }

  const [loaded, me] = await Promise.all([
    loadProfile(slug, viewer.userId),
    getOwnCard(viewer.userId),
  ]);
  if (loaded.status !== "ok") notFound();
  const { profile, isOwner, visibility } = loaded;
  const c = profile.resume.contact;

  const initials = (n: string) =>
    n
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("") || "L";

  return (
    <>
      <MemberTopBar />
      <main className="flex-1 bg-cream text-ink">
        {/* Three columns from the design: your counts, the profile, and a right column held for release 2 (people and Pulse), so it is not drawn. One column on a phone. */}
        <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-8 pb-24 sm:pb-8 md:grid md:grid-cols-[158px_minmax(0,1fr)] md:gap-4 md:items-start">
          <div className="hidden md:grid gap-3">
            <aside
              className="bg-white border border-rule rounded-2xl overflow-hidden"
              aria-label="Your job search"
            >
              <div className="h-11 bg-ink" />
              <div className="px-3 pb-4">
                <div
                  aria-hidden="true"
                  className="-mt-6 w-12 h-12 rounded-full bg-gold border-[3px] border-white flex items-center justify-center font-bold"
                >
                  {initials(me.name)}
                </div>
                <p className="mt-2 font-bold text-sm">{me.name}</p>
                {me.headline && (
                  <p className="text-xs text-ink-soft mt-0.5">{me.headline}</p>
                )}
                <Link
                  href="/dashboard/profile"
                  className="mt-3 inline-block text-xs font-bold underline"
                >
                  Profile settings
                </Link>
              </div>
              <dl className="border-t border-rule px-3 py-3 text-xs grid gap-2">
                {(
                  [
                    ["Suggested", me.counts.suggested],
                    ["Saved", me.counts.saved],
                    ["Applied", me.counts.applied],
                    ["Interview", me.counts.interview],
                  ] as const
                ).map(([label, n]) => (
                  <div key={label} className="flex justify-between">
                    <dt>{label}</dt>
                    <dd className="font-bold">{n}</dd>
                  </div>
                ))}
              </dl>
            </aside>
            <MemberMenu isAdmin={isAdminEmail(viewer.email)} plan={me.plan} />
          </div>
          <div className="min-w-0">
            {isOwner && !visibility.visible && (
              <p className="mb-3 rounded-xl bg-gold-soft px-4 py-3 text-sm font-bold">
                {WHY[visibility.reason]} Only you can see this page.
              </p>
            )}
            <header className="bg-white border border-rule rounded-2xl overflow-hidden">
              <div className="h-20 sm:h-24 bg-ink" />
              <div className="px-5 pb-5">
                <div
                  aria-hidden="true"
                  className="-mt-10 w-20 h-20 rounded-full bg-brand-blue-soft border-4 border-white flex items-center justify-center font-bold text-2xl text-brand-blue"
                >
                  {initials(c.fullName || "")}
                </div>
                <h1 className="mt-2 font-brand font-extrabold text-[30px] sm:text-[38px] leading-tight tracking-tight">
                  {c.fullName || "Lettr member"}
                </h1>
                {profile.headline && (
                  <p className="text-base mt-1">{profile.headline}</p>
                )}
                {(c.location || c.linkedin || c.website) && (
                  <p className="text-sm text-ink-soft mt-2">
                    {[c.location, c.linkedin, c.website]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <a
                    href={`/api/member-profile/resume?slug=${encodeURIComponent(profile.slug)}`}
                    className="inline-flex items-center rounded-full bg-ink text-white font-bold px-5 py-2.5 text-sm"
                  >
                    Download resume (PDF)
                  </a>
                  {!isOwner && <ReportProfileButton slug={profile.slug} />}
                </div>
                <p className="text-xs text-ink-soft mt-3">
                  Email, phone and contact details are not shown on Lettr
                  profiles.
                </p>
              </div>
            </header>
            <ResumeBody r={profile.resume} />
          </div>
        </div>
      </main>
    </>
  );
}
