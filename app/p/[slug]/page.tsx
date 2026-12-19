import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { loadProfile, type SharedResume } from "@/lib/member-profile";
import { getOwnCard } from "@/lib/own-card";
import { profileContinue } from "@/lib/after-sign-in";
import { checkViewer } from "@/lib/profile-viewer";
import { isAdminEmail } from "@/lib/admin-auth";
import { MemberShell } from "@/components/profile/MemberShell";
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
  <section className="mt-3 bg-white border border-rule rounded-2xl px-5 sm:px-6 py-[18px] text-sm leading-[1.55]">
    <h2 className="text-xs font-bold uppercase tracking-[0.08em] text-ink-soft mb-1.5">
      {title}
    </h2>
    {children}
  </section>
);

const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** The line under the page: what this member keeps to themselves, and what they chose to share. */
function hiddenNote(
  c: { phone?: string; email: string },
  first: string,
): string {
  if (c.phone && c.email) return `Phone and email shared by ${first}`;
  if (!c.phone && !c.email) return `Phone and email hidden by ${first}`;
  // Only one of them shows. Whatever the reason the other is missing, the visitor is told the same thing.
  return `Some contact details hidden by ${first}`;
}

const dates = (a?: string, b?: string) =>
  [a, b].filter((x) => x && x.trim()).join(" – ");

function Bullets({ items }: { items: string[] }) {
  const list = items.filter((b) => b.trim());
  if (!list.length) return null;
  return (
    <ul className="mt-1 list-disc pl-5 space-y-1 text-[#33415a]">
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
        <Section title="About">
          <p className="whitespace-pre-wrap text-[#33415a]">{r.summary}</p>
        </Section>
      )}
      {exp.length > 0 && (
        <Section title="Experience">
          <div className="space-y-5">
            {exp.map((e) => (
              <div key={e.id}>
                <p>
                  <b>{e.role || e.company}</b>
                  {[
                    e.role ? e.company : "",
                    e.location,
                    dates(e.startDate, e.endDate),
                  ]
                    .filter(Boolean)
                    .map((x) => ` · ${x}`)
                    .join("")}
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
                <p>
                  <b>{e.degree || e.school}</b>
                  {[
                    e.degree ? e.school : "",
                    dates(e.startDate, e.endDate),
                    e.grade,
                  ]
                    .filter(Boolean)
                    .map((x) => ` · ${x}`)
                    .join("")}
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
                  className="bg-brand-blue-soft text-brand-blue rounded-lg px-2.5 py-[5px] text-xs font-bold"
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
                  <p className="mt-1 whitespace-pre-wrap">{p.description}</p>
                )}
                <Bullets items={p.bullets ?? []} />
              </div>
            ))}
          </div>
        </Section>
      )}
      {certs.length > 0 && (
        <Section title="Certifications">
          <ul className="space-y-1">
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
          <p className="">{languages.join(", ")}</p>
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

  const firstName = (c.fullName || "").trim().split(/\s+/)[0] || "this member";
  const initials = (n: string) =>
    n
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => Array.from(w)[0]!.toUpperCase())
      .join("") || "L";

  return (
    <>
      <MemberShell me={me} isAdmin={isAdminEmail(viewer.email)}>
        {isOwner && !visibility.visible && (
          <p className="mb-3 rounded-xl bg-gold-soft px-4 py-3 text-sm font-bold">
            {WHY[visibility.reason]} Only you can see this page.
          </p>
        )}
        <header className="bg-white border border-rule rounded-2xl overflow-hidden">
          <div className="h-16 sm:h-[90px] bg-ink" />
          <div className="px-4 sm:px-6 pb-[18px]">
            <div
              aria-hidden="true"
              className="-mt-[38px] sm:-mt-12 w-[76px] h-[76px] sm:w-24 sm:h-24 rounded-full bg-brand-blue-soft border-4 border-white flex items-center justify-center font-bold text-2xl sm:text-[32px] text-brand-blue"
            >
              {initials(c.fullName || "")}
            </div>
            <div className="mt-2 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
              <div className="min-w-0 break-words [overflow-wrap:anywhere]">
                <h1 className="font-brand font-bold text-[22px] sm:text-[26px] leading-tight">
                  {c.fullName || "Lettr member"}
                </h1>
                {(profile.headline || c.location) && (
                  <p className="mt-0.5 text-sm sm:text-[15px]">
                    {[profile.headline, c.location].filter(Boolean).join(" · ")}
                  </p>
                )}
                {(c.linkedin || c.website) && (
                  <p className="mt-1.5 text-[13px] text-ink-soft">
                    {[c.linkedin, c.website].filter(Boolean).join(" · ")}
                  </p>
                )}
                {(c.phone || c.email) && (
                  <p className="mt-1.5 text-[13px] flex flex-wrap gap-x-4 gap-y-1">
                    {c.phone && <span>{c.phone}</span>}
                    {c.email && (
                      <a
                        href={`mailto:${encodeURIComponent(c.email).replace(/%40/g, "@")}`}
                        className="underline"
                      >
                        {c.email}
                      </a>
                    )}
                  </p>
                )}
              </div>
              <a
                href={`/api/member-profile/resume?slug=${encodeURIComponent(profile.slug)}`}
                className="inline-flex min-h-11 items-center rounded-full border border-[#c9c2b0] px-[14px] text-[13px] font-bold whitespace-nowrap"
              >
                Download resume
              </a>
            </div>
          </div>
        </header>
        <ResumeBody r={profile.resume} />
        {profile.links.length > 0 && (
          <Section title="Links">
            <ul className="space-y-1">
              {profile.links.map((l, i) => (
                <li key={i}>
                  <a
                    href={l.url}
                    rel="nofollow noopener noreferrer"
                    target="_blank"
                    className="underline"
                  >
                    {l.label || l.url}
                  </a>
                  <span className="text-xs text-ink-soft">
                    {" "}
                    ({hostOf(l.url)})
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-2 text-xs text-ink-soft">
          <p>{hiddenNote(c, firstName)}</p>
          {!isOwner && (
            <ReportProfileButton slug={profile.slug} withSeparator />
          )}
        </div>
      </MemberShell>
    </>
  );
}
