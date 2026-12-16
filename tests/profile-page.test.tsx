import { describe, it, expect, afterAll, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import pool, { createApplication, createUser, upsertResume } from "@/lib/db";
import { emptyResume } from "@/lib/types";
import { saveProfile } from "@/lib/member-profile";
import ProfilePage from "@/app/p/[slug]/page";

let signedIn: { id: string; email: string } | null = null;
vi.mock("@/lib/auth", () => ({
  auth: async () =>
    signedIn ? { user: { id: signedIn.id, email: signedIn.email } } : null,
}));

const users: string[] = [];
const OWNER_EMAIL = "owner.private@example.com";
const OWNER_PHONE = "+91 91234 56789";

async function member(name: string, email: string) {
  const id = randomUUID();
  users.push(id);
  await createUser({ id, email, passwordHash: "x", emailVerified: true, name });
  await pool.query("UPDATE users SET birth_date = '1990-01-01' WHERE id = $1", [
    id,
  ]);
  return id;
}
afterAll(async () => {
  await pool.query("DELETE FROM users WHERE id = ANY($1)", [users]);
});

describe("member profile page", () => {
  it("shows the profile owner's resume and the viewer's own counts, and never the owner's contact details or tracker", async () => {
    const tag = randomUUID().slice(0, 8);
    const owner = await member("Olivia Owner", `own-${tag}@example.com`);
    const viewer = await member("Victor Viewer", `view-${tag}@example.com`);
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
          fullName: "Olivia Owner",
          email: OWNER_EMAIL,
          phone: OWNER_PHONE,
        },
        summary: "Analyst who writes clear reports.",
      }),
    });
    const saved = await saveProfile(owner, {
      resumeId,
      headline: "Report analyst",
    });
    if (!saved.ok) throw new Error("profile not saved");
    // The owner has 3 applied; the viewer has 1 saved. The left card must show the viewer's numbers.
    for (let i = 0; i < 3; i++)
      await createApplication(owner, {
        company: "Acme",
        role: "Analyst",
        status: "applied",
      });
    await createApplication(viewer, {
      company: "Acme",
      role: "Analyst",
      status: "saved",
    });

    signedIn = { id: viewer, email: `view-${tag}@example.com` };
    const html = renderToStaticMarkup(
      await ProfilePage({
        params: Promise.resolve({ slug: saved.profile.slug }),
      }),
    );

    expect(html).toContain("Olivia Owner");
    expect(html).toContain("Report analyst");
    expect(html).toContain("Victor Viewer");
    expect(html).toMatch(/Saved<\/dt><dd[^>]*>1</);
    expect(html).toMatch(/Applied<\/dt><dd[^>]*>0</);
    expect(html).not.toContain(OWNER_EMAIL);
    expect(html).not.toContain(OWNER_PHONE);
  });
});
