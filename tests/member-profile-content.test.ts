import { describe, it, expect, afterAll, beforeEach, vi } from "vitest";
import { randomUUID } from "node:crypto";
import pool, { createUser, upsertResume } from "@/lib/db";
import { emptyResume, type ResumeData } from "@/lib/types";
import {
  cleanContactEmail,
  getEditorContent,
  getOwnProfile,
  loadProfile,
  loadProfileForDownload,
  saveContent,
  saveProfile,
  setProfileTakedown,
} from "@/lib/member-profile";
import {
  CONTENT_MAX_BYTES,
  cut,
  cleanUrl,
  contentFromResume,
  contentToResumeData,
  emptyContent,
  mergeImport,
  mergeSections,
  parseContent,
  sectionCounts,
  type ProfileContent,
} from "@/lib/profile-content";

let signedIn: { id: string; email: string } | null = null;
vi.mock("@/lib/auth", () => ({
  auth: async () =>
    signedIn ? { user: { id: signedIn.id, email: signedIn.email } } : null,
}));

const NOON = new Date("2026-12-15T06:30:00Z");
const users: string[] = [];
const save = (id: string, patch: Parameters<typeof saveProfile>[1]) =>
  saveProfile(id, patch, NOON);
const SECRET_PHONE = "+91 98765 43210";

function resumeData(): ResumeData {
  return {
    ...emptyResume,
    contact: {
      fullName: "Resume Name",
      email: "resume.email@example.com",
      phone: "+91 11111 22222",
      location: "Pune, India",
      linkedin: "linkedin.com/in/asha",
      website: "https://asha.example.com",
      nationality: "Indian",
      visaStatus: "Citizen",
      dateOfBirth: "1990-01-01",
    },
    summary: "Data analyst who loves clean dashboards.",
    experience: [
      {
        id: "e1",
        company: "Acme",
        role: "Analyst",
        startDate: "2020",
        endDate: "Present",
        bullets: ["Built reports"],
      },
    ],
    education: [
      {
        id: "d1",
        school: "IIT",
        degree: "BTech",
        startDate: "2012",
        endDate: "2016",
      },
    ],
    skills: ["SQL", "Python"],
    projects: [
      {
        id: "p1",
        name: "Dash",
        link: "https://github.com/asha/dash",
        description: "A dashboard",
      },
    ],
    customization: {
      accentColor: "#123456",
      showPhoto: true,
      photoDataUrl: "data:image/png;base64,AAAA",
    },
  };
}

async function member(
  o: { birthDate?: string | null; phone?: string | null } = {},
) {
  const id = randomUUID();
  users.push(id);
  await createUser({
    id,
    email: `mpc-${id}@example.com`,
    passwordHash: "x",
    emailVerified: true,
    name: "Asha Verma",
  });
  const dob = o.birthDate === undefined ? "1990-01-01" : o.birthDate;
  if (dob)
    await pool.query("UPDATE users SET birth_date = $2 WHERE id = $1", [
      id,
      dob,
    ]);
  if (o.phone !== null)
    await pool.query("UPDATE users SET phone = $2 WHERE id = $1", [
      id,
      o.phone ?? SECRET_PHONE,
    ]);
  const resumeId = randomUUID();
  await upsertResume({
    id: resumeId,
    userId: id,
    title: "Main",
    template: "classic",
    data: JSON.stringify(resumeData()),
  });
  signedIn = { id, email: `mpc-${id}@example.com` };
  return { id, resumeId, email: `mpc-${id}@example.com` };
}

afterAll(async () => {
  await pool.query("DELETE FROM users WHERE id = ANY($1)", [users]);
  await pool.end();
});
beforeEach(() => {
  signedIn = null;
});

/** Saves with whatever save counter the profile has now, as an editor that has just loaded would. */
const put = async (id: string, raw: unknown) => {
  const v =
    (
      await pool.query(
        "SELECT content_version AS v FROM member_profiles WHERE user_id = $1",
        [id],
      )
    ).rows[0]?.v ?? 0;
  return saveContent(id, raw, v);
};
const filled = (over: Partial<ProfileContent> = {}): ProfileContent => ({
  ...emptyContent(),
  about: "Hello there",
  city: "Delhi",
  skills: ["SQL"],
  ...over,
});

describe("the content rules", () => {
  it("keeps good content, drops blank rows, and never accepts a field it does not know", () => {
    const ok = parseContent({
      ...emptyContent(),
      about: "  Hi  ",
      experience: [
        {
          role: "Analyst",
          company: "",
          startDate: "",
          endDate: "",
          bullets: ["a"],
        },
        { role: "", company: "", startDate: "", endDate: "", bullets: [] },
      ],
      skills: ["SQL", ""],
    });
    expect(ok.ok && ok.content.about).toBe("Hi");
    expect(ok.ok && ok.content.experience).toHaveLength(1);
    expect(ok.ok && ok.content.skills).toEqual(["SQL"]);
    expect(parseContent({ ...emptyContent(), email: "a@b.com" }).ok).toBe(
      false,
    );
    expect(parseContent({ ...emptyContent(), phone: "123" }).ok).toBe(false);
    expect(parseContent("text").ok).toBe(false);
    expect(parseContent(null).ok).toBe(false);
  });

  it("enforces every count and length", () => {
    const bad = (over: Record<string, unknown>) =>
      parseContent({ ...emptyContent(), ...over }).ok;
    expect(bad({ about: "x".repeat(1501) })).toBe(false);
    expect(bad({ about: "x".repeat(1500) })).toBe(true);
    expect(bad({ city: "x".repeat(81) })).toBe(false);
    expect(bad({ skills: Array.from({ length: 61 }, (_, i) => `s${i}`) })).toBe(
      false,
    );
    expect(bad({ skills: ["x".repeat(41)] })).toBe(false);
    expect(
      bad({ languages: Array.from({ length: 16 }, (_, i) => `l${i}`) }),
    ).toBe(false);
    expect(
      bad({ achievements: Array.from({ length: 21 }, (_, i) => `a${i}`) }),
    ).toBe(false);
    const job = {
      role: "r",
      company: "c",
      startDate: "",
      endDate: "",
      bullets: [],
    };
    expect(bad({ experience: Array.from({ length: 21 }, () => job) })).toBe(
      false,
    );
    expect(
      bad({
        experience: [{ ...job, bullets: Array.from({ length: 7 }, () => "b") }],
      }),
    ).toBe(false);
    expect(bad({ experience: [{ ...job, bullets: ["b".repeat(301)] }] })).toBe(
      false,
    );
    expect(
      bad({
        customSections: Array.from({ length: 6 }, () => ({
          heading: "h",
          items: [],
        })),
      }),
    ).toBe(false);
  });

  it("never drops a row that has text in it: it refuses and says where", () => {
    const e = {
      role: "",
      company: "",
      startDate: "2020",
      endDate: "",
      bullets: ["did x"],
    };
    const r = parseContent({ ...emptyContent(), experience: [e] });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(
      /Experience, entry 1.*job title or a company/,
    );
    const l = parseContent({
      ...emptyContent(),
      links: [{ label: "Blog", url: "" }],
    });
    expect(!l.ok && l.error).toMatch(/Links, entry 1.*web address/);
    expect(
      parseContent({
        ...emptyContent(),
        education: [
          { school: "", degree: "", startDate: "", endDate: "", grade: "A" },
        ],
      }).ok,
    ).toBe(false);
    expect(
      parseContent({
        ...emptyContent(),
        projects: [
          { name: "", description: "", link: "https://x.example.com/" },
        ],
      }).ok,
    ).toBe(false);
    expect(
      parseContent({
        ...emptyContent(),
        certifications: [{ name: "", issuer: "X" }],
      }).ok,
    ).toBe(false);
    // A fully empty row is still just dropped.
    const empty = parseContent({
      ...emptyContent(),
      experience: [
        { role: "", company: "", startDate: "", endDate: "", bullets: [] },
      ],
      links: [{ label: "", url: "" }],
    });
    expect(
      empty.ok && empty.content.experience.length + empty.content.links.length,
    ).toBe(0);
  });

  it("refuses a custom section with no heading or an entry with no title, and ignores blank bullets", () => {
    const item = { title: "", subtitle: "X", bullets: [] as string[] };
    const noHeading = parseContent({
      ...emptyContent(),
      customSections: [{ heading: "", items: [{ title: "T", bullets: [] }] }],
    });
    expect(!noHeading.ok && noHeading.error).toMatch(
      /Your own sections, entry 1: add a heading/,
    );
    const noTitle = parseContent({
      ...emptyContent(),
      customSections: [{ heading: "Awards", items: [item] }],
    });
    expect(!noTitle.ok && noTitle.error).toMatch(/Awards.*needs a title/);
    const blank = parseContent({
      ...emptyContent(),
      experience: [
        {
          role: "",
          company: "",
          startDate: "",
          endDate: "",
          bullets: [" ", ""],
        },
      ],
    });
    expect(blank.ok && blank.content.experience).toEqual([]);
  });

  it("an import leaves out blank resume rows, so the counts match what will be saved", () => {
    const d = resumeData();
    d.experience = [
      ...d.experience,
      {
        id: "x",
        company: "",
        role: "",
        startDate: "",
        endDate: "",
        bullets: [],
      },
    ];
    d.customSections = [
      { id: "c", heading: "", items: [{ id: "i", title: "T", bullets: [] }] },
    ];
    const c = contentFromResume(d);
    expect(c.experience).toHaveLength(1);
    expect(c.customSections).toHaveLength(0);
    expect(sectionCounts(c).experience).toBe(1);
  });

  it("names the section and entry that broke a rule", () => {
    const long = parseContent({ ...emptyContent(), about: "x".repeat(2000) });
    expect(!long.ok && long.error).toMatch(/^About:/);
    const url = parseContent({
      ...emptyContent(),
      links: [{ label: "a", url: "not a url" }],
    });
    expect(!url.ok && url.error).toMatch(/Links, entry 1: Use a web address/);
    const skills = parseContent({
      ...emptyContent(),
      skills: ["x".repeat(41)],
    });
    expect(!skills.ok && skills.error).toMatch(/Skills, entry 1/);
  });

  it("counts length the way the rules do, so emoji cannot pass an import and fail a save", () => {
    const d = resumeData();
    d.summary = "😀".repeat(1500);
    const c = contentFromResume(d);
    expect(c.about.length).toBeLessThanOrEqual(1500);
    expect(parseContent(c).ok).toBe(true);
    expect(cut("😀😀", 3)).toBe("😀");
  });

  it("keeps the whole thing under the size limit", () => {
    const item = {
      title: "t".repeat(100),
      subtitle: "s".repeat(100),
      bullets: Array.from({ length: 6 }, () => "b".repeat(300)),
    };
    const big = {
      ...emptyContent(),
      about: "x".repeat(1500),
      customSections: Array.from({ length: 5 }, () => ({
        heading: "h",
        items: Array.from({ length: 10 }, () => item),
      })),
    };
    const r = parseContent(big);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/too much text/);
    expect(Buffer.byteLength(JSON.stringify(big))).toBeGreaterThan(
      CONTENT_MAX_BYTES,
    );
  });

  it("allows only http and https addresses", () => {
    for (const u of [
      "javascript:alert(1)",
      "data:text/html,x",
      "mailto:a@b.com",
      "ftp://x.com",
      "//x.com",
      "not a url",
      "https://x.com/a b",
    ]) {
      expect(cleanUrl(u), u).toBeNull();
      expect(
        parseContent({ ...emptyContent(), links: [{ label: "x", url: u }] }).ok,
        u,
      ).toBe(false);
    }
    expect(cleanUrl("https://example.com/a")).toBe("https://example.com/a");
    expect(cleanUrl("http://example.com")).toBe("http://example.com/");
    expect(
      parseContent({
        ...emptyContent(),
        projects: [{ name: "p", link: "javascript:x", description: "" }],
      }).ok,
    ).toBe(false);
  });

  it("strips control and direction-changing characters", () => {
    const r = parseContent({
      ...emptyContent(),
      about: "ab\u202ecd\u0007ef\u200e",
      skills: ["S\u2066Q\u2069L"],
    });
    expect(r.ok && r.content.about).toBe("abcdef");
    expect(r.ok && r.content.skills).toEqual(["SQL"]);
  });
});

describe("import from a resume", () => {
  it("brings in the sections, with no email, phone, photo, date of birth or city", () => {
    const c = contentFromResume(resumeData());
    const text = JSON.stringify(c);
    for (const secret of [
      "resume.email@example.com",
      "11111 22222",
      "photoDataUrl",
      "1990-01-01",
      "Indian",
      "Citizen",
      "Pune",
    ])
      expect(text, secret).not.toContain(secret);
    expect(c.city).toBe("");
    expect(c.about).toContain("Data analyst");
    expect(c.links.map((l) => l.url)).toEqual([
      "https://linkedin.com/in/asha",
      "https://asha.example.com/",
    ]);
    expect(parseContent(c).ok).toBe(true);
  });

  it("cuts a long resume to the profile's limits instead of failing", () => {
    const d = resumeData();
    d.summary = "s".repeat(5000);
    d.skills = Array.from({ length: 200 }, (_, i) => `skill${i}`);
    d.experience = Array.from({ length: 30 }, (_, i) => ({
      id: `e${i}`,
      company: "c",
      role: "r",
      startDate: "",
      endDate: "",
      bullets: Array.from({ length: 12 }, () => "b".repeat(900)),
    }));
    const c = contentFromResume(d);
    expect(c.about).toHaveLength(1500);
    expect(c.skills).toHaveLength(60);
    expect(c.experience).toHaveLength(20);
    expect(c.experience[0].bullets).toHaveLength(6);
    expect(c.experience[0].bullets[0]).toHaveLength(300);
  });

  it("counts what each section would bring", () => {
    const n = sectionCounts(contentFromResume(resumeData()));
    expect(n).toMatchObject({
      about: 1,
      experience: 1,
      education: 1,
      skills: 2,
      projects: 1,
      links: 2,
      certifications: 0,
    });
  });

  it("replace, add and skip, and the city is never touched", () => {
    const imported = contentFromResume(resumeData());
    const mine = filled({ about: "Mine", skills: ["Go", "SQL"] });
    const sections = ["about", "skills", "experience"] as const;
    const replaced = mergeImport(mine, imported, sections, "replace");
    expect(replaced.about).toContain("Data analyst");
    expect(replaced.skills).toEqual(["SQL", "Python"]);
    expect(replaced.experience).toHaveLength(1);
    expect(replaced.city).toBe("Delhi");

    const added = mergeImport(mine, imported, sections, "add");
    expect(added.about.startsWith("Mine")).toBe(true);
    expect(added.about).toContain("Data analyst");
    expect(added.skills).toEqual(["Go", "SQL", "Python"]);
    expect(added.experience).toHaveLength(1);

    const skipped = mergeImport(mine, imported, sections, "skip");
    expect(skipped.about).toBe("Mine");
    expect(skipped.skills).toEqual(["Go", "SQL"]);
    expect(skipped.experience).toHaveLength(1); // was empty, so skip still fills it
    expect(skipped.city).toBe("Delhi");
  });

  it("merges in the editor without touching or checking anything else, and says when entries were left out", () => {
    const imported = contentFromResume(resumeData());
    const half = {
      ...emptyContent(),
      links: [{ label: "Half typed", url: "" }],
      experience: [
        {
          role: "",
          company: "",
          startDate: "",
          endDate: "",
          bullets: ["typing"],
        },
      ],
    };
    const out = mergeSections(half, imported, ["skills", "education"], "add");
    expect(out.content.links).toEqual(half.links); // a half-typed row survives
    expect(out.content.experience).toEqual(half.experience);
    expect(out.content.skills).toEqual(["SQL", "Python"]);
    expect(out.trimmed).toBe(false);

    const manySkills = {
      ...emptyContent(),
      skills: Array.from({ length: 59 }, (_, i) => `s${i}`),
    };
    const over = mergeSections(manySkills, imported, ["skills"], "add");
    expect(over.content.skills).toHaveLength(60);
    expect(over.trimmed).toBe(true);
  });

  it("adding twice does not repeat an entry, and a section not chosen is left alone", () => {
    const imported = contentFromResume(resumeData());
    const once = mergeImport(
      emptyContent(),
      imported,
      ["experience", "skills"],
      "add",
    );
    const twice = mergeImport(once, imported, ["experience", "skills"], "add");
    expect(twice.experience).toHaveLength(1);
    expect(twice.skills).toEqual(["SQL", "Python"]);
    expect(twice.education).toHaveLength(0);
    expect(twice.about).toBe("");
  });
});

describe("saving and showing own content", () => {
  it("needs a profile, refuses bad content, and is refused while taken down", async () => {
    const m = await member();
    expect(await put(m.id, filled())).toMatchObject({
      ok: false,
      error: "no_profile",
    });
    await save(m.id, {});
    expect(await put(m.id, { nope: 1 })).toMatchObject({
      ok: false,
      error: "invalid",
    });
    expect(await put(m.id, filled())).toMatchObject({ ok: true });
    await setProfileTakedown(m.id, "admin", true, "test");
    expect(await put(m.id, filled({ about: "changed" }))).toMatchObject({
      ok: false,
      error: "taken_down",
    });
  });

  it("shows the resume until the first save, then the member's own text, with the account name", async () => {
    const owner = await member();
    const out = await save(owner.id, { showCity: true, showLinks: true });
    if (!out.ok) throw new Error("save failed");
    const viewer = await member();

    const before = await loadProfile(out.profile.slug, viewer.id, NOON);
    if (before.status !== "ok") throw new Error("not ok");
    expect(before.profile.resume.contact.fullName).toBe("Resume Name");
    expect(before.profile.resume.summary).toContain("Data analyst");

    expect(
      await put(
        owner.id,
        filled({
          about: "My own words",
          city: "Delhi",
          links: [{ label: "Blog", url: "https://blog.example.com/" }],
        }),
      ),
    ).toMatchObject({ ok: true });
    const after = await loadProfile(out.profile.slug, viewer.id, NOON);
    if (after.status !== "ok") throw new Error("not ok");
    expect(after.profile.resume.summary).toBe("My own words");
    expect(after.profile.resume.contact.fullName).toBe("Asha Verma");
    expect(after.profile.resume.contact.location).toBe("Delhi");
    expect(after.profile.links).toEqual([
      { label: "Blog", url: "https://blog.example.com/" },
    ]);
    expect(JSON.stringify(after.profile)).not.toContain("Data analyst");
  });

  it("shows the city and links only when ticked, and never links in the download", async () => {
    const owner = await member();
    const out = await save(owner.id, {});
    if (!out.ok) throw new Error("save failed");
    await put(
      owner.id,
      filled({
        links: [{ label: "Blog", url: "https://blog.example.com/" }],
        projects: [
          { name: "P", link: "https://p.example.com/", description: "d" },
        ],
      }),
    );
    const viewer = await member();
    const off = await loadProfile(out.profile.slug, viewer.id, NOON);
    if (off.status !== "ok") throw new Error("x");
    expect(off.profile.links).toEqual([]);
    expect(off.profile.resume.contact.location).toBeUndefined();
    expect(JSON.stringify(off.profile)).not.toContain("p.example.com");

    await save(owner.id, { showCity: true, showLinks: true });
    const on = await loadProfile(out.profile.slug, viewer.id, NOON);
    if (on.status !== "ok") throw new Error("x");
    expect(on.profile.links).toHaveLength(1);
    expect(on.profile.resume.contact.location).toBe("Delhi");

    const dl = await loadProfileForDownload(out.profile.slug, viewer.id, NOON);
    expect(JSON.stringify(dl)).not.toContain("blog.example.com");
    expect(JSON.stringify(dl)).not.toContain("p.example.com");
  });

  it("keeps working when the resume behind it is deleted, because the text is the member's own", async () => {
    const owner = await member();
    const out = await save(owner.id, {});
    if (!out.ok) throw new Error("save failed");
    const viewer = await member();
    await pool.query("DELETE FROM resumes WHERE id = $1", [owner.resumeId]);
    expect((await loadProfile(out.profile.slug, viewer.id, NOON)).status).toBe(
      "not_found",
    ); // no content yet: hidden
    await put(owner.id, filled());
    const got = await loadProfile(out.profile.slug, viewer.id, NOON);
    expect(got.status).toBe("ok");
  });

  it("the editor starts from the resume (with its city) before a save, and from the saved text after", async () => {
    const owner = await member();
    await save(owner.id, {});
    const own = await getOwnProfile(owner.id);
    const first = await getEditorContent(owner.id, own.profile);
    expect(first?.fromResume).toBe(true);
    expect(first?.content.city).toBe("Pune, India");
    expect(first?.content.about).toContain("Data analyst");
    await put(owner.id, filled());
    const second = await getEditorContent(
      owner.id,
      (await getOwnProfile(owner.id)).profile,
    );
    expect(second).toMatchObject({
      fromResume: false,
      content: { about: "Hello there" },
    });
  });

  it("page and PDF come from the same builder: same name and text, and the PDF never has links", async () => {
    const owner = await member();
    const out = await save(owner.id, { showLinks: true });
    if (!out.ok) throw new Error("save failed");
    await put(
      owner.id,
      filled({
        about: "Shared text",
        links: [{ label: "L", url: "https://l.example.com/" }],
      }),
    );
    const viewer = await member();
    const page = await loadProfile(out.profile.slug, viewer.id, NOON);
    const pdf = await loadProfileForDownload(out.profile.slug, viewer.id, NOON);
    if (page.status !== "ok" || !pdf) throw new Error("x");
    expect(pdf.resume.summary).toBe(page.profile.resume.summary);
    expect(pdf.resume.contact.fullName).toBe(
      page.profile.resume.contact.fullName,
    );
    expect(contentToResumeData(filled(), "N").contact.email).toBe("");
  });
});

describe("an editor left open in an old tab", () => {
  it("cannot overwrite newer text, and a good save moves the counter on", async () => {
    const m = await member();
    await save(m.id, {});
    const first = await saveContent(m.id, filled({ about: "one" }), 0);
    expect(first).toMatchObject({ ok: true, version: 1 });
    expect(
      await saveContent(m.id, filled({ about: "from the old tab" }), 0),
    ).toMatchObject({ ok: false, error: "changed" });
    expect(await saveContent(m.id, filled({ about: "two" }), 1)).toMatchObject({
      ok: true,
      version: 2,
    });
    const row = (
      await pool.query(
        "SELECT content->>'about' AS a FROM member_profiles WHERE user_id = $1",
        [m.id],
      )
    ).rows[0];
    expect(row.a).toBe("two");
  });
});

describe("the phone and email switches", () => {
  it("shows only the contact email, never the sign-in email, and the switch needs one", async () => {
    const owner = await member();
    expect(await save(owner.id, { showEmail: true })).toMatchObject({
      ok: false,
      error: "contact_email_needed",
    });
    expect(await save(owner.id, { contactEmail: "not an address" })).toMatchObject({
      ok: false,
      error: "bad_contact_email",
    });
    const out = await save(owner.id, {
      contactEmail: "  Pia.Work@Example.com ",
      showEmail: true,
    });
    if (!out.ok) throw new Error("save failed");
    expect(out.profile.contact_email).toBe("pia.work@example.com");
    const viewer = await member();
    const g = await loadProfile(out.profile.slug, viewer.id, NOON);
    if (g.status !== "ok") throw new Error("x");
    expect(g.profile.resume.contact.email).toBe("pia.work@example.com");
    const pdf = JSON.stringify(
      await loadProfileForDownload(out.profile.slug, viewer.id, NOON),
    );
    expect(pdf).toContain("pia.work@example.com");
    expect(pdf).not.toContain(owner.email);
    expect(JSON.stringify(g)).not.toContain(owner.email);
    // Taking the address away switches the email off with it.
    const gone = await save(owner.id, { contactEmail: null });
    if (!gone.ok) throw new Error("save failed");
    expect(gone.profile).toMatchObject({ contact_email: null, show_email: false });
  });

  it("accepts plain addresses only", () => {
    expect(cleanContactEmail("  Pia.Work+jobs@Example.co.in ")).toBe("pia.work+jobs@example.co.in");
    expect(cleanContactEmail("   ")).toBeNull();
    expect(cleanContactEmail(null)).toBeNull();
    for (const bad of [
      "nope",
      "a@b",
      "a b@c.dd",
      "a@@b.cc",
      ".a@b.cc",
      "a.@b.cc",
      "a..b@c.cc",
      "a@b..cc",
      "a@-b.cc",
      "a@b.c",
      "a\u0000@b.cc",
      "a\u202e@b.cc",
      "a\u200b@b.cc",
      "a@b.cc\r\nBcc: x@y.zz",
      "<a@b.cc>",
      "a@b.cc,c@d.ee",
      "a@b.co?cc=boss@corp.com",
      "x".repeat(65) + "@b.cc",
      "a@" + "b".repeat(250) + ".cc",
    ])
      expect(cleanContactEmail(bad), JSON.stringify(bad)).toBeUndefined();
  });

  it("lets the switch go off even when a bad address comes with it, and never turns it on without an address", async () => {
    const owner = await member();
    await save(owner.id, { contactEmail: "pia.work@example.com", showEmail: true });
    const off = await save(owner.id, { showEmail: false, contactEmail: "nope" });
    if (!off.ok) throw new Error("hiding must be allowed");
    expect(off.profile).toMatchObject({ show_email: false, contact_email: "pia.work@example.com" });
    await save(owner.id, { contactEmail: null });
    expect(await save(owner.id, { showEmail: true })).toMatchObject({ ok: false, error: "contact_email_needed" });
    expect(await save(owner.id, { contactEmail: null, showEmail: true })).toMatchObject({ ok: false, error: "contact_email_needed" });
    expect(await save(owner.id, { contactEmail: "a\u0000@b.cc" })).toMatchObject({ ok: false, error: "bad_contact_email" });
  });

  it("show nothing for a switch that was on before there was a contact email (and the migration turns those off)", async () => {
    const owner = await member();
    const out = await save(owner.id, {});
    if (!out.ok) throw new Error("save failed");
    await pool.query("UPDATE member_profiles SET show_email = true, contact_email = NULL WHERE user_id = $1", [owner.id]);
    const viewer = await member();
    const g = await loadProfile(out.profile.slug, viewer.id, NOON);
    if (g.status !== "ok") throw new Error("x");
    expect(g.profile.resume.contact.email).toBe("");
    expect(JSON.stringify(g)).not.toContain(owner.email);
    const { MIGRATIONS } = await import("@/lib/migrations");
    await pool.query(MIGRATIONS.find((x) => x.id === "0015_member_profile_contact_email")!.sql);
    expect((await pool.query("SELECT show_email FROM member_profiles WHERE user_id = $1", [owner.id])).rows[0].show_email).toBe(false);
  });

  it("are off by default, and show nothing until switched on, on the page, the PDF and the owner's preview", async () => {
    const owner = await member();
    const out = await save(owner.id, {});
    if (!out.ok) throw new Error("save failed");
    expect(out.profile).toMatchObject({ show_phone: false, show_email: false });
    const viewer = await member();
    const seen = async (id = viewer.id) => {
      const g = await loadProfile(out.profile.slug, id, NOON);
      if (g.status !== "ok") throw new Error("x");
      return g.profile.resume.contact;
    };
    expect(await seen()).toMatchObject({ email: "" });
    expect((await seen()).phone).toBeUndefined();

    await save(owner.id, { showPhone: true });
    expect((await seen()).phone).toBe(SECRET_PHONE);
    expect((await seen()).email).toBe("");
    await save(owner.id, { showEmail: true, contactEmail: "pia.work@example.com" });
    expect((await seen()).email).toBe("pia.work@example.com");
    const pdf = await loadProfileForDownload(out.profile.slug, viewer.id, NOON);
    expect(pdf?.resume.contact).toMatchObject({
      phone: SECRET_PHONE,
      email: "pia.work@example.com",
    });
    expect(await seen(owner.id)).toMatchObject({
      phone: SECRET_PHONE,
      email: "pia.work@example.com",
    });

    await save(owner.id, { showPhone: false, showEmail: false });
    expect(JSON.stringify(await seen())).not.toContain(SECRET_PHONE);
    expect(JSON.stringify(await seen())).not.toContain("pia.work@example.com");
    expect(JSON.stringify(await seen())).not.toContain(owner.email);
  });

  it("never show the resume's own email or phone, only the account's", async () => {
    const owner = await member();
    const out = await save(owner.id, { showPhone: true, showEmail: true, contactEmail: "pia.work@example.com" });
    if (!out.ok) throw new Error("save failed");
    const viewer = await member();
    const g = await loadProfile(out.profile.slug, viewer.id, NOON);
    expect(JSON.stringify(g)).not.toContain("resume.email@example.com");
    expect(JSON.stringify(g)).not.toContain("11111 22222");
  });

  it("show no phone when the account has none", async () => {
    const owner = await member({ phone: null });
    const out = await save(owner.id, { showPhone: true });
    if (!out.ok) throw new Error("save failed");
    const viewer = await member();
    const g = await loadProfile(out.profile.slug, viewer.id, NOON);
    if (g.status !== "ok") throw new Error("x");
    expect(g.profile.resume.contact.phone).toBeUndefined();
  });

  it("are refused on the server for an under-18 or a member with no birth date", async () => {
    const kid = await member({ birthDate: "2012-01-01" });
    expect(await save(kid.id, { showPhone: true })).toMatchObject({
      ok: false,
      error: "under_18",
    });
    expect(await save(kid.id, { showEmail: true, contactEmail: "pia.work@example.com" })).toMatchObject({
      ok: false,
      error: "under_18",
    });
    // A profile that exists for a member whose birth date is unknown (set directly: a new profile needs one).
    const none = await member();
    const made = await save(none.id, {});
    if (!made.ok) throw new Error("save failed");
    await pool.query("UPDATE users SET birth_date = NULL WHERE id = $1", [
      none.id,
    ]);
    expect(await save(none.id, { showEmail: true, contactEmail: "pia.work@example.com" })).toMatchObject({
      ok: false,
      error: "birth_date_needed",
    });
    expect(await save(none.id, { showPhone: true })).toMatchObject({
      ok: false,
      error: "birth_date_needed",
    });
    expect(
      (
        await pool.query(
          "SELECT show_email, show_phone FROM member_profiles WHERE user_id = $1",
          [none.id],
        )
      ).rows[0],
    ).toMatchObject({ show_email: false, show_phone: false });
    const adult = await member();
    expect(await save(adult.id, { showEmail: true, contactEmail: "pia.work@example.com" })).toMatchObject({
      ok: true,
    });
    await pool.query(
      "UPDATE users SET birth_date = '2012-01-01' WHERE id = $1",
      [adult.id],
    );
    expect(await save(adult.id, { showEmail: false })).toMatchObject({
      ok: true,
    }); // turning off is always allowed
  });

  it("do not make a hidden or taken-down profile visible to anyone else", async () => {
    const owner = await member();
    const out = await save(owner.id, {
      showEmail: true,
      contactEmail: "pia.work@example.com",
      showPhone: true,
      hidden: true,
    });
    if (!out.ok) throw new Error("save failed");
    const viewer = await member();
    expect((await loadProfile(out.profile.slug, viewer.id, NOON)).status).toBe(
      "not_found",
    );
    expect(
      await loadProfileForDownload(out.profile.slug, viewer.id, NOON),
    ).toBeNull();
    await save(owner.id, { hidden: false });
    await setProfileTakedown(owner.id, "admin", true, "t");
    expect((await loadProfile(out.profile.slug, viewer.id, NOON)).status).toBe(
      "not_found",
    );
  });
});

describe("the routes", () => {
  const json = (body: unknown, method = "POST") =>
    new Request("http://x", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  it("/api/member-profile/content: sign-in, shape, no profile, save, taken down", async () => {
    const route = await import("@/app/api/member-profile/content/route");
    expect(
      (await route.PUT(json({ content: filled(), version: 0 }, "PUT"))).status,
    ).toBe(401);
    const m = await member();
    expect((await route.PUT(json({}, "PUT"))).status).toBe(400);
    expect(
      (await route.PUT(json({ content: filled(), version: 0 }, "PUT"))).status,
    ).toBe(409);
    await save(m.id, {});
    expect(
      (
        await route.PUT(
          json({ content: { ...filled(), email: "a@b.c" }, version: 0 }, "PUT"),
        )
      ).status,
    ).toBe(400);
    const ok = await route.PUT(json({ content: filled(), version: 0 }, "PUT"));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({
      ok: true,
      content: { about: "Hello there" },
      version: 1,
    });
    // An editor that loaded before that save (version 0) is told, and nothing is overwritten.
    const stale = await route.PUT(
      json({ content: filled({ about: "older tab" }), version: 0 }, "PUT"),
    );
    expect(stale.status).toBe(409);
    expect((await stale.json()).changed).toBe(true);
    expect(
      (
        await pool.query(
          "SELECT content->>'about' AS a FROM member_profiles WHERE user_id = $1",
          [m.id],
        )
      ).rows[0].a,
    ).toBe("Hello there");
    expect((await route.PUT(json({ content: filled() }, "PUT"))).status).toBe(
      400,
    ); // a version is required
    await setProfileTakedown(m.id, "admin", true, "t");
    expect(
      (await route.PUT(json({ content: filled(), version: 0 }, "PUT"))).status,
    ).toBe(403);
  });

  it("/api/member-profile/import: only the member's own resume, saves nothing, copies no contact detail", async () => {
    const route = await import("@/app/api/member-profile/import/route");
    expect((await route.POST(json({ resumeId: "x" }))).status).toBe(401);
    const a = await member();
    const b = await member();
    signedIn = { id: a.id, email: a.email };
    expect((await route.POST(json({}))).status).toBe(400);
    expect((await route.POST(json({ resumeId: b.resumeId }))).status).toBe(400); // someone else's
    const copy = randomUUID();
    await pool.query(
      "INSERT INTO resumes (id, user_id, title, data, parent_id) VALUES ($1,$2,'Copy','{}'::jsonb,$3)",
      [copy, a.id, a.resumeId],
    );
    expect((await route.POST(json({ resumeId: copy }))).status).toBe(400); // a tailored copy

    const counts = await route.POST(json({ resumeId: a.resumeId }));
    expect(counts.status).toBe(200);
    expect((await counts.json()).counts).toMatchObject({
      about: 1,
      experience: 1,
      skills: 2,
    });

    const got = await route.POST(json({ resumeId: a.resumeId }));
    const body = await got.json();
    expect(body.imported.skills).toEqual(["SQL", "Python"]);
    expect(body.imported.city).toBe(""); // the city is never copied
    const text = JSON.stringify(body);
    for (const secret of [
      "resume.email@example.com",
      "11111 22222",
      "1990-01-01",
      "photoDataUrl",
    ])
      expect(text, secret).not.toContain(secret);
    expect(
      (
        await pool.query(
          "SELECT content FROM member_profiles WHERE user_id = $1",
          [a.id],
        )
      ).rows,
    ).toHaveLength(0); // nothing saved, no profile made
  });

  it("/api/member-profile: reports the contact switches and what the account has", async () => {
    const route = await import("@/app/api/member-profile/route");
    await member();
    const created = await (
      await route.PUT(
        json(
          { showEmail: true, showPhone: true, contactEmail: "pia.work@example.com" },
          "PUT",
        ),
      )
    ).json();
    expect(created).toMatchObject({
      showEmail: true,
      showPhone: true,
      hasPhone: true,
      contactEmail: "pia.work@example.com",
      hasContent: false,
    });
    const kid = await member({ birthDate: "2012-01-01" });
    const res = await route.PUT(
      json({ showEmail: true, contactEmail: "pia.work@example.com" }, "PUT"),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/18/);
    // Without a contact email the switch cannot go on, and a bad address is refused.
    const noEmail = await member();
    const need = await route.PUT(json({ showEmail: true }, "PUT"));
    expect(need.status).toBe(400);
    expect((await need.json()).error).toMatch(/contact email/);
    const bad = await route.PUT(json({ contactEmail: "nope" }, "PUT"));
    expect(bad.status).toBe(400);
    expect(noEmail.id).toBeTruthy();
    expect(kid.id).toBeTruthy();
  });
});

describe("migration 0014", () => {
  it("is additive, comes after 0013, and is safe to run twice", async () => {
    const { MIGRATIONS } = await import("@/lib/migrations");
    const ids = MIGRATIONS.map((x) => x.id);
    expect(ids.indexOf("0014_member_profile_content")).toBe(
      ids.indexOf("0013_member_settings") + 1,
    );
    const sql = MIGRATIONS.find(
      (x) => x.id === "0014_member_profile_content",
    )!.sql;
    expect(sql).not.toMatch(
      /DROP\s+(TABLE|COLUMN)|DELETE\s+FROM|UPDATE\s+\w+\s+SET|ADD COLUMN[^;]*NOT NULL(?![^;]*DEFAULT)/i,
    );
    await pool.query(sql);
    await pool.query(sql);
    const m = await member();
    await save(m.id, {});
    const row = (
      await pool.query(
        "SELECT content, show_phone, show_email FROM member_profiles WHERE user_id = $1",
        [m.id],
      )
    ).rows[0];
    expect(row).toMatchObject({
      content: null,
      show_phone: false,
      show_email: false,
    });
  });

  it("refuses content over the size the database allows", async () => {
    const m = await member();
    await save(m.id, {});
    await expect(
      pool.query(
        "UPDATE member_profiles SET content = $2::jsonb WHERE user_id = $1",
        [m.id, JSON.stringify({ about: "x".repeat(120_000) })],
      ),
    ).rejects.toThrow(/member_profiles_content_size/);
  });
});

describe("migration 0015", () => {
  it("adds the contact email after 0014, additive and safe to run twice", async () => {
    const { MIGRATIONS } = await import("@/lib/migrations");
    const ids = MIGRATIONS.map((x) => x.id);
    expect(ids.indexOf("0015_member_profile_contact_email")).toBe(
      ids.indexOf("0014_member_profile_content") + 1,
    );
    const sql = MIGRATIONS.find(
      (x) => x.id === "0015_member_profile_contact_email",
    )!.sql;
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS contact_email TEXT/);
    expect(sql).not.toMatch(/DROP COLUMN|DROP TABLE|DELETE FROM/i);
    // The only data step turns old email switches off; it changes nothing else.
    expect(sql.match(/UPDATE /gi)).toHaveLength(1);
    expect(sql).toMatch(/UPDATE member_profiles SET show_email = FALSE WHERE show_email AND contact_email IS NULL;/);
    await pool.query(sql);
    await pool.query(sql);
  });
});
