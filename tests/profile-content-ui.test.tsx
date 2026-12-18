import { describe, it, expect, afterAll, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import pool, { createUser, upsertResume } from "@/lib/db";
import { emptyResume } from "@/lib/types";
import { saveContent, saveProfile } from "@/lib/member-profile";
import { emptyContent } from "@/lib/profile-content";
import ProfilePage from "@/app/p/[slug]/page";
import { ProfileContentEditor } from "@/components/profile/ProfileContentEditor";
import { ProfileSettings } from "@/components/profile/ProfileSettings";

let signedIn: { id: string; email: string } | null = null;
vi.mock("@/lib/auth", () => ({
  auth: async () =>
    signedIn ? { user: { id: signedIn.id, email: signedIn.email } } : null,
}));

const users: string[] = [];
const PHONE = "+91 90000 11111";
async function member(name: string, email: string) {
  const id = randomUUID();
  users.push(id);
  await createUser({ id, email, passwordHash: "x", emailVerified: true, name });
  await pool.query(
    "UPDATE users SET birth_date = '1990-01-01', phone = $2 WHERE id = $1",
    [id, PHONE],
  );
  return id;
}
afterAll(async () => {
  await pool.query("DELETE FROM users WHERE id = ANY($1)", [users]);
});

describe("the visitor page", () => {
  async function setup() {
    const tag = randomUUID().slice(0, 8);
    const owner = await member("Pia Owner", `po-${tag}@example.com`);
    const viewer = await member("Vik Viewer", `vv-${tag}@example.com`);
    const resumeId = randomUUID();
    await upsertResume({
      id: resumeId,
      userId: owner,
      title: "Main",
      template: "classic",
      data: JSON.stringify({
        ...emptyResume,
        contact: { ...emptyResume.contact, fullName: "Pia Owner" },
        summary: "From the resume.",
      }),
    });
    const saved = await saveProfile(
      owner,
      { resumeId },
      new Date("2026-12-15T06:30:00Z"),
    );
    if (!saved.ok) throw new Error("profile not saved");
    await saveContent(
      owner,
      {
        ...emptyContent(),
        about: "Own words here.",
        links: [{ label: "My blog", url: "https://blog.example.com/" }],
      },
      0,
    );
    return { owner, viewer, tag, slug: saved.profile.slug };
  }
  const render = async (id: string, email: string, slug: string) => {
    signedIn = { id, email };
    return renderToStaticMarkup(
      await ProfilePage({ params: Promise.resolve({ slug }) }),
    );
  };

  it("shows no phone or email until switched on, and then shows them with the right footer", async () => {
    const s = await setup();
    const off = await render(s.viewer, `vv-${s.tag}@example.com`, s.slug);
    expect(off).toContain("Own words here.");
    expect(off).not.toContain(PHONE);
    expect(off).not.toContain(`po-${s.tag}@example.com`);
    expect(off).toContain("Phone and email hidden by Pia");
    expect(off).not.toContain("blog.example.com"); // links are off

    await saveProfile(
      s.owner,
      { showPhone: true, showEmail: true, contactEmail: "po-work@example.com", showLinks: true },
      new Date("2026-12-15T06:30:00Z"),
    );
    const on = await render(s.viewer, `vv-${s.tag}@example.com`, s.slug);
    expect(on).toContain(PHONE);
    expect(on).toContain("mailto:po-work@example.com");
    expect(on).toContain("My blog");
    expect(on).toContain("(blog.example.com)"); // the real host is shown next to the name
    expect(on).toContain("Phone and email shared by Pia");
    expect(on).not.toContain("hidden by Pia");

    // Only one of them showing: one plain line, whatever the reason the other is missing.
    await saveProfile(s.owner, { showPhone: false }, new Date("2026-12-15T06:30:00Z"));
    const one = await render(s.viewer, `vv-${s.tag}@example.com`, s.slug);
    expect(one).toContain("Some contact details hidden by Pia");
  });
});

describe("the visitor page layout", () => {
  it("follows the design: name, headline and city on one line, About card, plain Download resume, footer line with Report only for others", async () => {
    const tag = randomUUID().slice(0, 8);
    const owner = await member("Pia Owner", `lo-${tag}@example.com`);
    const viewer = await member("Vik Viewer", `lv-${tag}@example.com`);
    const resumeId = randomUUID();
    await upsertResume({
      id: resumeId,
      userId: owner,
      title: "Main",
      template: "classic",
      data: JSON.stringify({
        ...emptyResume,
        contact: {
          ...emptyResume.contact,
          fullName: "Pia Owner",
          location: "Pune",
        },
        summary: "From the resume.",
      }),
    });
    const saved = await saveProfile(
      owner,
      { resumeId, headline: "Data Analyst", showCity: true },
      new Date("2026-12-15T06:30:00Z"),
    );
    if (!saved.ok) throw new Error("profile not saved");
    const at = async (id: string, email: string) => {
      signedIn = { id, email };
      return renderToStaticMarkup(
        await ProfilePage({
          params: Promise.resolve({ slug: saved.profile.slug }),
        }),
      );
    };
    const other = await at(viewer, `lv-${tag}@example.com`);
    expect(other).toContain("Data Analyst · Pune");
    expect(other).toContain(">About<");
    expect(other).not.toContain(">Summary<");
    expect(other).toContain(">Download resume<");
    expect(other).not.toContain("Open to work");
    expect(other).toContain("Phone and email hidden by Pia");
    expect(other).toContain("Report profile");
    const own = await at(owner, `lo-${tag}@example.com`);
    expect(own).toContain("Phone and email hidden by Pia");
    expect(own).not.toContain("Report profile");
  });
});

describe("the editor", () => {
  const props = {
    initial: {
      ...emptyContent(),
      about: "Hello",
      skills: ["SQL"],
      city: "Pune",
    },
    fromResume: false,
    version: 0,
    resumes: [{ id: "r1", title: "Main" }],
    resumeId: "r1",
    name: "Pia Owner",
    takenDown: false,
  };

  it("shows each section with its own labelled fields, the import button and both save buttons", () => {
    const html = renderToStaticMarkup(
      <ProfileContentEditor
        {...props}
        initial={{
          ...props.initial,
          experience: [
            {
              role: "Analyst",
              company: "Acme",
              startDate: "2020",
              endDate: "",
              bullets: ["Did x"],
            },
          ],
        }}
      />,
    );
    for (const t of [
      "Import from resume",
      "Save changes",
      "About",
      "Experience",
      "Skills",
      "Education",
      "Projects",
      "Links",
      "Certifications",
      "Languages",
      "Achievements",
    ])
      expect(html, t).toContain(t);
    expect(html).toContain('for="pc-about"');
    expect(html).toContain('id="pc-about"');
    expect(html).toContain("Pia Owner");
    expect(html).toContain("Remove SQL");
    expect(html).toContain("Did x");
    expect(html).not.toContain('role="dialog"'); // the import window is closed until asked for
  });

  it("says the page still shows the resume until the first save, and locks saving when taken down", () => {
    expect(
      renderToStaticMarkup(<ProfileContentEditor {...props} fromResume />),
    ).toContain("shows your resume until you save");
    const down = renderToStaticMarkup(
      <ProfileContentEditor {...props} takenDown />,
    );
    expect(down).toContain("taken down");
    expect(down).toMatch(/<button[^>]*disabled[^>]*>Save changes/);
  });
});

describe("the settings card (no contact email yet)", () => {
  it("cannot switch the email on until a contact email is saved, and says why", () => {
    const html = renderToStaticMarkup(
      <ProfileSettings
        initial={{
          exists: true,
          slug: "abc",
          resumeId: "r1",
          headline: "",
          showCity: false,
          showLinks: false,
          showPhone: false,
          showEmail: false,
          hidden: false,
          takenDown: false,
          hiddenReason: null,
          under18: false,
          hasPhone: true,
          contactEmail: "",
          hasContent: false,
          resumes: [{ id: "r1", title: "Main" }],
        }}
        origin="https://x.test"
      />,
    );
    expect(html).toMatch(/<input id="show-email"[^>]*disabled/);
    expect(html).toContain("Save a contact email first");
  });
});

describe("the settings card", () => {
  const base = {
    exists: true,
    slug: "abc",
    resumeId: "r1",
    headline: "",
    showCity: false,
    showLinks: false,
    showPhone: false,
    showEmail: false,
    hidden: false,
    takenDown: false,
    hiddenReason: null,
    under18: false,
    hasPhone: true,
    contactEmail: "me.work@example.com",
    hasContent: false,
    resumes: [{ id: "r1", title: "Main" }],
  };
  it("shows the two contact switches off, with a field for a separate contact email", () => {
    const html = renderToStaticMarkup(
      <ProfileSettings initial={base} origin="https://x.test" />,
    );
    expect(html).toContain("Contact details");
    expect(html).toContain("Show my phone");
    expect(html).toContain("Show my email");
    expect(html).toContain('id="contact-email"');
    expect(html).toContain("me.work@example.com");
    expect(html).toContain("never shown");
    expect(html).not.toMatch(/Phone, email and address are never shown/);
  });
  it("asks for a phone number in Settings first, and blocks both switches for under-18s", () => {
    const noPhone = renderToStaticMarkup(
      <ProfileSettings
        initial={{ ...base, hasPhone: false }}
        origin="https://x.test"
      />,
    );
    expect(noPhone).toContain("Add a phone number in");
    const kid = renderToStaticMarkup(
      <ProfileSettings
        initial={{ ...base, under18: true }}
        origin="https://x.test"
      />,
    );
    expect(kid).toContain("only be shown from age 18");
    for (const id of ["show-phone", "show-email"])
      expect(kid).toMatch(new RegExp(`<input id="${id}"[^>]*disabled`));
    expect(kid).toContain('aria-describedby="contact-under18"');
  });
});
