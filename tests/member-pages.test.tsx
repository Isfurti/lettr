import { describe, it, expect, afterAll, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import pool, { createApplication, createUser, upsertResume } from "@/lib/db";
import { emptyResume } from "@/lib/types";
import { ensureSearchProfile } from "@/lib/search-profile";
import { todayInIndia } from "@/lib/age";
import MemberHomePage from "@/app/home/page";
import SearchProfilePage from "@/app/dashboard/search-profile/page";
import ApplicationsPage from "@/app/dashboard/applications/page";
import ProfileSettingsPage from "@/app/dashboard/profile/page";
import JobAlertsPage from "@/app/jobs/alerts/page";
import DashboardPage from "@/app/dashboard/page";
import LinkedInPage from "@/app/dashboard/linkedin/page";
import InterviewPage from "@/app/dashboard/interview/page";
import FeedbackPage from "@/app/dashboard/feedback/page";

let signedIn: { id: string; email: string } | null = null;
vi.mock("@/lib/auth", () => ({
  auth: async () =>
    signedIn ? { user: { id: signedIn.id, email: signedIn.email } } : null,
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost" }),
}));
vi.mock("next/navigation", async (orig) => ({
  ...(await orig<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
}));
vi.mock("next-auth/react", () => ({
  useSession: () => ({ status: "authenticated" }),
  signOut: vi.fn(),
}));

const users: string[] = [];
const jobs: string[] = [];

async function member(opts: { resume?: boolean } = {}) {
  const id = randomUUID();
  users.push(id);
  const email = `mp-${id}@example.com`;
  await createUser({
    id,
    email,
    passwordHash: "x",
    emailVerified: true,
    name: "Hema Home",
    countryCode: "IN",
  });
  if (opts.resume !== false) {
    await upsertResume({
      id: randomUUID(),
      userId: id,
      title: "Main",
      template: "classic",
      data: JSON.stringify({
        ...emptyResume,
        contact: {
          ...emptyResume.contact,
          fullName: "Hema Home",
          location: "Pune, India",
        },
        experience: [
          {
            id: randomUUID(),
            company: "Co",
            role: "Data Analyst",
            startDate: "2020",
            endDate: "Present",
            bullets: ["x"],
          },
        ],
        skills: ["Power BI", "SQL"],
      }),
    });
    await ensureSearchProfile(id);
  }
  signedIn = { id, email };
  return id;
}

async function suggest(userId: string, title: string, terms: string[]) {
  const id = randomUUID();
  jobs.push(id);
  await pool.query(
    `INSERT INTO jobs (id, source, source_job_id, company_name, title, apply_url, slug, location_text, country_code, remote, description_text, status, expires_at)
     VALUES ($1,'lever:mp',$1,'Acme Analytics',$2,'https://jobs.example.com/mp',$3,'Pune','IN',false,'x','active', now() + interval '30 days')`,
    [id, title, `mp-${id.replace(/-/g, "").slice(0, 12)}`],
  );
  await pool.query(
    `INSERT INTO job_matches (id, user_id, job_id, score, matched_terms, state, suggested_on) VALUES ($1,$2,$3,5,$4,'suggested',$5::date)`,
    [randomUUID(), userId, id, JSON.stringify(terms), todayInIndia()],
  );
}

afterAll(async () => {
  await pool.query("DELETE FROM users WHERE id = ANY($1)", [users]);
  await pool.query("DELETE FROM jobs WHERE id = ANY($1)", [jobs]);
});

const home = async (sp: Record<string, string> = {}) =>
  renderToStaticMarkup(
    await MemberHomePage({ searchParams: Promise.resolve(sp) }),
  );

describe("member home (/home)", () => {
  it("sends a signed-out visitor to sign in and back to Home", async () => {
    signedIn = null;
    await expect(home()).rejects.toThrow(/NEXT_REDIRECT/);
    const err = await home().catch((e) => e);
    expect(String(err.digest)).toContain("/login?continue=home");
  });

  it("sends a signed-out visitor of the search profile editor back to the editor after sign-in", async () => {
    signedIn = null;
    const err = await SearchProfilePage().catch((e) => e);
    expect(String(err.digest)).toContain("/login?continue=search-profile");
  });

  it("shows the design: your counts, the dashboard options, Suggested with its matches, New jobs, alerts and your search profile", async () => {
    const id = await member();
    await suggest(id, "Power BI Developer", ["Power BI", "SQL"]);
    await createApplication(id, {
      company: "Acme",
      role: "Analyst",
      status: "saved",
    });
    const html = await home();
    expect(html).toContain("Hema Home");
    expect(html).toMatch(/Saved<\/dt><dd[^>]*>1</);
    expect(html).toMatch(/Suggested<\/dt><dd[^>]*>1</);
    for (const label of [
      "Dashboard",
      "Applications",
      "Interview practice",
      "Templates",
      "Feedback",
      "Help",
    ]) {
      expect(html).toContain(label);
    }
    // One feed with four tabs; For you is the one open, and the country toggle belongs to Latest and Fresher only.
    expect(html).toContain("Jobs for you");
    for (const tab of ["For you", "Latest", "Remote", "Fresher"]) expect(html).toContain(`>${tab}</a>`);
    expect(html).toMatch(/aria-current="page"[^>]*href="\/home\?tab=for-you&amp;country=IN">For you</);
    expect(html).not.toContain('aria-label="Country"');
    expect(html).toContain("1 new today");
    expect(html).toContain("Power BI Developer");
    expect(html).toContain("Matches your resume:");
    expect(html).toContain('aria-label="Apply Power BI Developer on');
    expect(html).toContain("Tailor my resume");
    expect(html).toContain("Hide Power BI Developer");
    expect(html).toContain('href="https://jobs.example.com/mp"');
    expect(html).toContain("See all Suggested in your tracker");
    expect(html).toContain("Showing jobs for");
    expect(html).toContain("Job alerts");
    expect(html).toContain('href="/jobs/alerts"');
    expect(html).toContain("Your search profile");
    expect(html).toContain('href="/dashboard/search-profile"');
    // Home is the tab you are on.
    expect(html).toMatch(/aria-current="page"[^>]*>(?:<svg.*?<\/svg>)Home</);
    // The search card goes to the jobs search.
    expect(html).toContain('action="/jobs"');
    expect(html).toContain('name="place"');
  });

  it("does not show the account menu under the phone layout of Home, and never a Network item", async () => {
    await member();
    const html = await home();
    expect(html).not.toContain("Network");
    expect(html).not.toContain('class="md:hidden mt-6"');
  });

  it("switches the feed tab and the country from the address", async () => {
    await member();
    const seed = async (title: string, country: string, remote: boolean, level: string | null) => {
      const id = randomUUID();
      jobs.push(id);
      await pool.query(
        `INSERT INTO jobs (id, source, source_job_id, company_name, title, apply_url, slug, location_text, country_code, remote, description_text, status, expires_at, experience_level)
         VALUES ($1,'lever:tabs',$1,'Tab Co',$2,'https://jobs.example.com/tab',$3,'Somewhere',$4,$5,'x','active', now() + interval '30 days', $6)`,
        [id, title, `tab-${id.replace(/-/g, "").slice(0, 12)}`, country, remote, level],
      );
    };
    await seed("Tabtest India Analyst", "IN", false, null);
    await seed("Tabtest US Analyst", "US", false, null);
    await seed("Tabtest US Fresher", "US", false, "fresher");
    await seed("Tabtest Remote Analyst", "", true, null);
    const latest = await home({ tab: "latest" });
    expect(latest).toContain('aria-label="Country"');
    expect(latest).toContain("Tabtest India Analyst");
    expect(latest).not.toContain("Tabtest US Analyst");
    expect(latest).toContain('href="/jobs?country=IN"');
    const us = await home({ tab: "latest", country: "US" });
    expect(us).toContain("Tabtest US Analyst");
    expect(us).not.toContain("Tabtest India Analyst");
    expect(us).toContain('href="/jobs?country=US"');
    const remote = await home({ tab: "remote" });
    expect(remote).toContain("Tabtest Remote Analyst");
    expect(remote).toContain('href="/jobs?remote=1"');
    expect(remote).not.toContain('aria-label="Country"');
    const fresher = await home({ tab: "fresher", country: "US" });
    expect(fresher).toContain("Tabtest US Fresher");
    expect(fresher).not.toContain("Tabtest US Analyst");
    expect(fresher).toContain('href="/jobs?country=US&amp;experience=fresher"');
    // Anything odd falls back to For you and the member's own country.
    expect(await home({ tab: "nonsense", country: "ZZ" })).toContain("Jobs for you");
    expect(latest).toContain("Latest jobs");
    // The country is kept when the tab changes.
    expect(us).toContain('href="/home?tab=remote&amp;country=US"');
    expect(await home({ tab: "latest", country: "ZZ" })).toContain("Tabtest India Analyst");
    // A hidden job leaves the feed.
    const slug = (await pool.query("SELECT slug FROM jobs WHERE title = 'Tabtest India Analyst' AND source = 'lever:tabs'")).rows[0].slug;
    await pool.query(
      "INSERT INTO job_matches (id, user_id, job_id, state) SELECT gen_random_uuid()::text, $1, id, 'dismissed' FROM jobs WHERE slug = $2",
      [signedIn!.id, slug],
    );
    expect(await home({ tab: "latest" })).not.toContain("Tabtest India Analyst");
  });

  it("asks a member with no resume to build one, and hides the search profile card", async () => {
    await member({ resume: false });
    const html = await home();
    expect(html).toContain("Add a resume and Lettr will suggest jobs");
    expect(html).not.toContain("Your search profile");
  });
});

describe("pages that share the member layout", () => {
  it("the tracker, alerts, profile settings and search profile pages use the top bar and the left cards, not the old sidebar", async () => {
    await member();
    const pages = {
      tracker: renderToStaticMarkup(await ApplicationsPage()),
      alerts: renderToStaticMarkup(
        await JobAlertsPage({ searchParams: Promise.resolve({}) }),
      ),
      settings: renderToStaticMarkup(
        await ProfileSettingsPage({ searchParams: Promise.resolve({}) }),
      ),
      searchProfile: renderToStaticMarkup(await SearchProfilePage()),
    };
    for (const [name, html] of Object.entries(pages)) {
      expect(html, name).toContain('aria-label="Your job search"');
      expect(html, name).toContain('aria-label="Your account"');
      expect(html, name).not.toContain('aria-label="Open menu"');
    }
    expect(pages.tracker).toMatch(
      /aria-current="page"[^>]*>(?:<svg.*?<\/svg>)Tracker</,
    );
    expect(pages.alerts).toMatch(
      /aria-current="page"[^>]*>(?:<svg.*?<\/svg>)Jobs</,
    );
    expect(pages.settings).toMatch(
      /aria-current="page"[^>]*>(?:<svg.*?<\/svg>)Me</,
    );
    // The settings page is "Edit profile" with the radios the design shows, and no Network.
    expect(pages.settings).toContain("Edit profile");
    expect(pages.settings).not.toContain("Network");
    // The search profile page shows the resume's skills with a remove button for each.
    expect(pages.searchProfile).toContain("Remove Power BI");
    expect(pages.searchProfile).toContain("Remove SQL");
    // The country is picked from a list, not typed, and the Me page links to this editor on every screen size.
    expect(pages.searchProfile).toContain('<select id="sp-country"');
    expect(pages.settings).toContain('href="/dashboard/search-profile"');
  });

  it("shows when paid Premium ends under Your plan, on the moved pages too", async () => {
    const id = await member();
    await pool.query(
      "UPDATE users SET plan = 'pro', pro_until = $2 WHERE id = $1",
      [id, "2027-03-01T12:00:00Z"],
    );
    const html = renderToStaticMarkup(await ApplicationsPage());
    expect(html).toContain("Your plan");
    expect(html).toContain("Active until 1 Mar 2027");
  });

  it("shows the right-hand cards under the page on a tablet, so the editor link is reachable below the wide layout", async () => {
    await member();
    const html = await home();
    expect(html).toContain("md:grid lg:hidden");
  });

  it("puts the account menu under the page on a phone, so Sign out is still reachable", async () => {
    await member();
    const html = renderToStaticMarkup(
      await JobAlertsPage({ searchParams: Promise.resolve({}) }),
    );
    expect(html).toContain('class="md:hidden mt-6"');
    expect(html).toContain("Sign out");
  });
});

describe("the dashboard, LinkedIn, interview and feedback pages", () => {
  it("use the member layout too, so no signed-in page keeps the old sidebar", async () => {
    await member();
    const pages = {
      dashboard: renderToStaticMarkup(await DashboardPage({ searchParams: Promise.resolve({}) })),
      linkedin: renderToStaticMarkup(await LinkedInPage()),
      interview: renderToStaticMarkup(await InterviewPage()),
      feedback: renderToStaticMarkup(await FeedbackPage()),
    };
    for (const [name, html] of Object.entries(pages)) {
      expect(html, name).toContain('aria-label="Your job search"');
      expect(html, name).toContain('aria-label="Your account"');
      expect(html, name).not.toContain('aria-label="Open menu"');
      expect(html, name).not.toContain("shadow-[6px_6px_0_var(--ink)]");
    }
  });
});
