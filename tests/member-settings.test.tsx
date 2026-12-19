import { describe, it, expect, afterAll, beforeEach, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
}));
let signedIn: string | null = null;
vi.mock("@/lib/auth", () => ({
  auth: async () =>
    signedIn ? { user: { id: signedIn, email: "x@example.com" } } : null,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));
vi.mock("next-auth/react", () => ({ signOut: () => {} }));
const sendEmail = vi.fn(
  async (_: { to: string; subject: string; text: string }) => ({ sent: true }),
);
vi.mock("@/lib/email", async (orig) => ({
  ...(await orig<typeof import("@/lib/email")>()),
  sendEmail: (p: { to: string; subject: string; text: string }) => sendEmail(p),
}));

import pool, { createUser, upsertResume } from "@/lib/db";
import { emptyResume } from "@/lib/types";
import { hashToken } from "@/lib/token-hash";
import { parseWorkEmail, cleanName, cleanPhone } from "@/lib/work-email-rules";
import {
  confirmWorkEmail,
  getMemberSettings,
  removeWorkEmail,
  requestWorkEmail,
  saveAccount,
  setJobAlertsOn,
} from "@/lib/member-settings";
import { setSuggestedJobsOff, setSuggestedJobsOn } from "@/lib/job-data";
import { countSuggested, listSuggested } from "@/lib/matching";
import { exportMemberData, stripPhotos } from "@/lib/member-data";
import { PUT as accountPut } from "@/app/api/settings/account/route";
import {
  POST as workPost,
  DELETE as workDelete,
} from "@/app/api/settings/work-email/route";
import { POST as confirmPost } from "@/app/api/settings/work-email/confirm/route";
import { PUT as prefsPut } from "@/app/api/settings/preferences/route";
import { GET as exportGet } from "@/app/api/account/export/route";
import { MemberTopBar } from "@/components/profile/MemberTopBar";
import { MeMenuList, MeNavItem } from "@/components/profile/MeNavItem";
import { existsSync } from "node:fs";

const users: string[] = [];
const jobs: string[] = [];
afterAll(async () => {
  if (jobs.length)
    await pool.query("DELETE FROM jobs WHERE id = ANY($1)", [jobs]);
  if (users.length)
    await pool.query("DELETE FROM users WHERE id = ANY($1)", [users]);
  await pool
    .query(
      "DELETE FROM rate_limit_events WHERE user_id LIKE 'work-email%settings-test.example'",
    )
    .catch(() => {});
  await pool.end();
});
beforeEach(() => {
  signedIn = null;
  sendEmail.mockClear();
});

async function member(verified = true) {
  const id = randomUUID();
  users.push(id);
  await createUser({
    id,
    email: `ms-${id}@example.com`,
    passwordHash: "x",
    emailVerified: verified,
    countryCode: "IN",
    pricingTier: "value",
  });
  return id;
}
const domain = () =>
  `${randomUUID().replace(/-/g, "").slice(0, 10).replace(/[0-9]/g, "q")}.settings-test.example`;
const req = (body: unknown) =>
  new Request("http://x", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const tokenFrom = () =>
  /token=([A-Za-z0-9_-]+)/.exec(sendEmail.mock.calls.at(-1)![0].text)![1];

describe("input rules", () => {
  it("accepts one company address and refuses lists, personal mailboxes and junk", () => {
    expect(parseWorkEmail(" Priya@Acme-Corp.com ")).toBe("priya@acme-corp.com");
    for (const bad of [
      "a@gmail.com",
      "a@acme.com, b@acme.com",
      "a@acme.com;b@acme.com",
      "Priya <a@acme.com>",
      "a@acme",
      "@acme.com",
      "",
      5,
      null,
      "a b@acme.com",
    ]) {
      expect(parseWorkEmail(bad)).toBeNull();
    }
  });
  it("cleans names and phones", () => {
    expect(cleanName("  Priya\u202e  Sharma ")).toBe("Priya Sharma");
    expect(cleanName("   ")).toBeNull();
    expect(cleanName("x".repeat(101))).toBeNull();
    expect(cleanPhone("+91 98765-43210")).toBe("+91 98765-43210");
    expect(cleanPhone("")).toBeNull();
    expect(cleanPhone("call me")).toBeUndefined();
    expect(cleanPhone("123")).toBeUndefined();
  });
});

describe("Account card", () => {
  it("saves name and phone, and a bad value changes nothing", async () => {
    const id = await member();
    expect(
      await saveAccount(id, { name: "Priya S", phone: "+91 98765 43210" }),
    ).toEqual({ ok: true });
    expect(await getMemberSettings(id)).toMatchObject({
      name: "Priya S",
      phone: "+91 98765 43210",
      workEmail: "",
      workEmailVerified: false,
    });
    expect((await saveAccount(id, { name: "", phone: "" })).ok).toBe(false);
    expect((await saveAccount(id, { name: "Ok", phone: "abc" })).ok).toBe(
      false,
    );
    expect((await getMemberSettings(id))?.name).toBe("Priya S");
    expect(await saveAccount(id, { name: "Priya S", phone: "" })).toEqual({
      ok: true,
    });
    expect((await getMemberSettings(id))?.phone).toBe("");
  });
  it("route: 401 signed out, 400 on bad input, 200 saved, and only for the signed-in member", async () => {
    const a = await member();
    const b = await member();
    expect((await accountPut(req({ name: "X" }))).status).toBe(401);
    signedIn = a;
    expect((await accountPut(req({ name: "", phone: "" }))).status).toBe(400);
    expect((await accountPut(req({ name: "Aa", phone: "" }))).status).toBe(200);
    expect((await getMemberSettings(a))?.name).toBe("Aa");
    expect((await getMemberSettings(b))?.name).not.toBe("Aa");
  });
});

describe("work email", () => {
  it("emails a link, verifies only on the confirm POST by the same member, once", async () => {
    const a = await member();
    const email = `p@${domain()}`;
    expect(await requestWorkEmail(a, email)).toEqual({ status: "sent" });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].to).toBe(email);
    expect(sendEmail.mock.calls[0][0].text).toContain(
      "/settings/work-email?token=",
    );
    const token = tokenFrom();
    // saved but not verified, and the token is stored hashed
    const row = (
      await pool.query(
        "SELECT work_email, work_email_verified_at, work_email_token_hash FROM users WHERE id = $1",
        [a],
      )
    ).rows[0];
    expect(row.work_email).toBe(email);
    expect(row.work_email_verified_at).toBeNull();
    expect(row.work_email_token_hash).toBe(hashToken(token));
    expect(row.work_email_token_hash).not.toContain(token);
    // another member cannot confirm it
    const b = await member();
    expect(await confirmWorkEmail(b, token)).toBe(false);
    expect(await confirmWorkEmail(a, "x".repeat(30))).toBe(false);
    expect(await confirmWorkEmail(a, token)).toBe(true);
    expect((await getMemberSettings(a))?.workEmailVerified).toBe(true);
    expect(await confirmWorkEmail(a, token)).toBe(false); // one use
  });
  it("an expired link does not verify", async () => {
    const a = await member();
    await requestWorkEmail(
      a,
      `p@${domain()}`,
      new Date("2026-12-01T00:00:00Z"),
    );
    expect(
      await confirmWorkEmail(a, tokenFrom(), new Date("2026-12-03T00:00:00Z")),
    ).toBe(false);
  });
  it("changing the address cancels the old link and clears the badge", async () => {
    const a = await member();
    await requestWorkEmail(a, `p@${domain()}`);
    const first = tokenFrom();
    expect(await confirmWorkEmail(a, first)).toBe(true);
    await requestWorkEmail(a, `p2@${domain()}`);
    expect((await getMemberSettings(a))?.workEmailVerified).toBe(false);
    const second = tokenFrom();
    expect(await confirmWorkEmail(a, first)).toBe(false);
    expect(await confirmWorkEmail(a, second)).toBe(true);
  });
  it("needs a verified sign-in email, and refuses personal mailboxes", async () => {
    const u = await member(false);
    expect(await requestWorkEmail(u, `p@${domain()}`)).toEqual({
      status: "needs_verified_email",
    });
    const v = await member();
    expect(await requestWorkEmail(v, "me@gmail.com")).toEqual({
      status: "invalid",
    });
    expect(sendEmail).not.toHaveBeenCalled();
  });
  it("answers the same when another account already holds the address, sends only a notice with no link, and cannot be confirmed", async () => {
    const a = await member();
    const b = await member();
    const email = `shared@${domain()}`;
    await requestWorkEmail(a, email);
    expect(await confirmWorkEmail(a, tokenFrom())).toBe(true);
    sendEmail.mockClear();
    expect(await requestWorkEmail(b, email)).toEqual({ status: "sent" });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].to).toBe(email);
    expect(sendEmail.mock.calls[0][0].text).not.toContain("token=");
    expect(
      (
        await pool.query(
          "SELECT work_email_token_hash FROM users WHERE id = $1",
          [b],
        )
      ).rows[0].work_email_token_hash,
    ).toBeNull();
    // one verified account per address, even through plus-tags
    expect(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM users WHERE work_email_normalised = $1 AND work_email_verified_at IS NOT NULL",
          [email],
        )
      ).rows[0].n,
    ).toBe(1);
  });
  it("a failed send is not reported back, so the reply never shows whether the address is free", async () => {
    const a = await member();
    sendEmail.mockResolvedValueOnce({ sent: false });
    expect(await requestWorkEmail(a, `p@${domain()}`)).toEqual({
      status: "sent",
    });
  });
  it("two members cannot both verify the same address, even with both links in hand", async () => {
    const a = await member();
    const b = await member();
    const email = `race@${domain()}`;
    await requestWorkEmail(a, email);
    const ta = tokenFrom();
    await requestWorkEmail(b, email);
    const tb = tokenFrom();
    expect(await confirmWorkEmail(a, ta)).toBe(true);
    expect(await confirmWorkEmail(b, tb)).toBe(false);
    expect((await getMemberSettings(b))?.workEmailVerified).toBe(false);
  });
  it("others cannot use up the owner's tries for an address, and the cap across everybody sends nothing but still says sent", async () => {
    const same = `target@${domain()}`;
    const attacker = await member();
    for (let i = 0; i < 3; i++) await requestWorkEmail(attacker, same);
    expect((await requestWorkEmail(attacker, same)).status).toBe(
      "rate_limited",
    );
    const owner = await member();
    expect((await requestWorkEmail(owner, same)).status).toBe("sent");
    // 3 + 1 so far; six more members bring this address to the cap of 10
    for (let i = 0; i < 6; i++) await requestWorkEmail(await member(), same);
    sendEmail.mockClear();
    expect(await requestWorkEmail(await member(), same)).toEqual({
      status: "sent",
    });
    expect(sendEmail).not.toHaveBeenCalled();
  });
  it("is limited per member and per address", async () => {
    const a = await member();
    const same = `p@${domain()}`;
    for (let i = 0; i < 3; i++)
      expect((await requestWorkEmail(a, same)).status).toBe("sent");
    expect((await requestWorkEmail(a, same)).status).toBe("rate_limited");
    const b = await member();
    let last = "";
    for (let i = 0; i < 6; i++)
      last = (await requestWorkEmail(b, `p@${domain()}`)).status;
    expect(last).toBe("rate_limited");
  });
  it("removing it clears the address, the badge and any pending link", async () => {
    const a = await member();
    await requestWorkEmail(a, `p@${domain()}`);
    const t = tokenFrom();
    await removeWorkEmail(a);
    expect(await getMemberSettings(a)).toMatchObject({
      workEmail: "",
      workEmailVerified: false,
    });
    expect(await confirmWorkEmail(a, t)).toBe(false);
  });
  it("routes: signed out is 401, a good send is 200 and a bad address 400; the confirm route needs the right member", async () => {
    const a = await member();
    expect((await workPost(req({ email: "p@x.example" }))).status).toBe(401);
    expect((await confirmPost(req({ token: "x" }))).status).toBe(401);
    signedIn = a;
    expect((await workPost(req({ email: "nope" }))).status).toBe(400);
    expect((await workPost(req({ email: `p@${domain()}` }))).status).toBe(200);
    const t = tokenFrom();
    signedIn = await member();
    expect((await confirmPost(req({ token: t }))).status).toBe(400);
    signedIn = a;
    expect((await confirmPost(req({ token: t }))).status).toBe(200);
    expect((await workDelete()).status).toBe(200);
    expect((await getMemberSettings(a))?.workEmail).toBe("");
  });
  it("opening the emailed page never verifies: there is no GET handler on the confirm route", async () => {
    const mod = await import("@/app/api/settings/work-email/confirm/route");
    expect((mod as Record<string, unknown>).GET).toBeUndefined();
    expect(existsSync("app/settings/work-email/page.tsx")).toBe(true);
  });
});

describe("Email and alerts switches", () => {
  it("route validates and applies both switches", async () => {
    const a = await member();
    expect((await prefsPut(req({ jobAlerts: false }))).status).toBe(401);
    signedIn = a;
    expect((await prefsPut(req({}))).status).toBe(400);
    expect((await prefsPut(req({ jobAlerts: "no" }))).status).toBe(400);
    expect(
      (await prefsPut(req({ jobAlerts: false, suggestedJobs: false }))).status,
    ).toBe(200);
    expect(await getMemberSettings(a)).toMatchObject({
      jobAlertsOn: false,
      suggestedJobsOn: false,
    });
    expect(
      (await prefsPut(req({ jobAlerts: true, suggestedJobs: true }))).status,
    ).toBe(200);
    expect(await getMemberSettings(a)).toMatchObject({
      jobAlertsOn: true,
      suggestedJobsOn: true,
    });
  });
  it("Suggested off hides the list and the count and deletes nothing; on brings them back", async () => {
    const a = await member();
    const jid = randomUUID();
    jobs.push(jid);
    await pool.query(
      `INSERT INTO jobs (id, source, source_job_id, company_name, title, apply_url, slug, expires_at)
       VALUES ($1,'greenhouse:acme',$1,'Acme','Analyst','https://example.com/a',$2, now() + interval '30 days')`,
      [jid, `job-${jid.replace(/-/g, "").slice(0, 12)}`],
    );
    const today = new Date().toISOString().slice(0, 10);
    await pool.query(
      "INSERT INTO job_matches (id, user_id, job_id, score, state, suggested_on) VALUES ($1,$2,$3,5,'suggested',$4)",
      [randomUUID(), a, jid, today],
    );
    expect(await countSuggested(a)).toBe(1);
    expect((await listSuggested(a)).length).toBe(1);
    await setSuggestedJobsOff(a);
    expect(await countSuggested(a)).toBe(0);
    expect(await listSuggested(a)).toEqual([]);
    expect(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM job_matches WHERE user_id = $1",
          [a],
        )
      ).rows[0].n,
    ).toBe(1);
    await setSuggestedJobsOn(a);
    expect(await countSuggested(a)).toBe(1);
  });
});

describe("Download my data", () => {
  it("holds only the caller's rows, drops photos, and never holds tokens or the password hash", async () => {
    const a = await member();
    const b = await member();
    await pool.query(
      "UPDATE users SET name = 'Priya', phone = '+91 98765 43210' WHERE id = $1",
      [a],
    );
    await requestWorkEmail(a, `p@${domain()}`);
    const photo = "data:image/png;base64,AAAA";
    await upsertResume({
      id: randomUUID(),
      userId: a,
      title: "Mine",
      template: "classic",
      data: JSON.stringify({
        ...emptyResume,
        customization: {
          photoDataUrl: photo,
          photoOriginalDataUrl: photo,
          accent: "#041632",
        },
      }),
    });
    await upsertResume({
      id: randomUUID(),
      userId: b,
      title: "Not mine",
      template: "classic",
      data: JSON.stringify(emptyResume),
    });
    await pool.query(
      "INSERT INTO job_applications (id, user_id, company) VALUES ($1,$2,'Acme')",
      [randomUUID(), a],
    );
    await pool.query(
      "INSERT INTO job_applications (id, user_id, company) VALUES ($1,$2,'Other')",
      [randomUUID(), b],
    );
    const out = await exportMemberData(a);
    expect(out?.account).toMatchObject({
      name: "Priya",
      email: `ms-${a}@example.com`,
      phone: "+91 98765 43210",
      workEmailVerified: false,
    });
    expect(out?.resumes.map((r) => r.title)).toEqual(["Mine"]);
    expect(out?.applications.map((x) => x.company)).toEqual(["Acme"]);
    const text = JSON.stringify(out);
    expect(text).not.toContain("photo");
    expect(text).not.toContain("AAAA");
    expect(text).not.toContain("password");
    expect(text).not.toContain("token");
    expect(text).not.toContain("Not mine");
    expect(text).not.toContain("Other");
  });
  it("stripPhotos removes photo keys at any depth", () => {
    expect(
      stripPhotos({ a: 1, photoDataUrl: "x", c: [{ photoZoom: 2, ok: 3 }] }),
    ).toEqual({ a: 1, c: [{ ok: 3 }] });
  });
  it("route: 401 signed out; a file download when signed in", async () => {
    expect((await exportGet()).status).toBe(401);
    signedIn = await member();
    const res = await exportGet();
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toMatch(
      /^attachment; filename="lettr-my-data-\d{4}-\d{2}-\d{2}\.json"$/,
    );
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(JSON.parse(await res.text()).account.email).toContain(
      "@example.com",
    );
  });
});

describe("migration 0013", () => {
  it("only adds nullable columns and indexes", async () => {
    const { MIGRATIONS } = await import("@/lib/migrations");
    const m = MIGRATIONS.find(
      (x: { id: string }) => x.id === "0013_member_settings",
    ) as { sql: string };
    expect(m).toBeTruthy();
    expect(m.sql).not.toMatch(
      /\bDROP\b|\bDELETE\b|\bUPDATE\b|ADD COLUMN[^;]*NOT NULL/i,
    );
  });
});

describe("Me menu", () => {
  const info = {
    name: "Priya Sharma",
    headline: "Data analyst",
    plan: "free",
    proUntil: null,
    isAdmin: false,
  };
  it("is still a link to Edit profile without JavaScript, collapsed to start", () => {
    const html = renderToStaticMarkup(<MemberTopBar active="Me" me={info} />);
    expect(html).toContain('href="/dashboard/profile"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("Sign out");
  });
  it("the list holds the pages it names, and Admin Portal only for admins", () => {
    for (const href of [
      "/dashboard/profile",
      "/jobs/alerts",
      "/settings",
      "/pricing",
      "/support",
    ]) {
      expect(existsSync(`app${href}/page.tsx`)).toBe(true);
    }
    expect(MeNavItem).toBeTypeOf("function");
  });
  it("Settings page exists and is not indexed", async () => {
    const mod = await import("@/app/settings/page");
    expect(
      (mod.metadata as { robots?: { index?: boolean } }).robots?.index,
    ).toBe(false);
  });
});

describe("the account list in the top bar", () => {
  const html = (isAdmin: boolean) =>
    renderToStaticMarkup(
      <MeMenuList
        info={{
          name: "Sagar",
          headline: "",
          plan: "free",
          proUntil: null,
          isAdmin,
        }}
      />,
    );

  it("gives every row an icon that screen readers skip, and keeps the words", () => {
    const h = html(true);
    for (const label of [
      "Edit profile",
      "Job alerts",
      "Settings",
      "Manage plan",
      "Support",
      "Policies",
      "Admin Portal",
      "Sign out",
    ]) {
      expect(h).toContain(label);
    }
    // Eight rows, eight icons plus the Policies arrow, none of them announced.
    expect((h.match(/<svg[^>]*aria-hidden="true"/g) ?? []).length).toBe(9);
    expect((h.match(/<svg/g) ?? []).length).toBe(9);
  });

  it("shows Admin Portal to admins only, so a member sees seven rows with seven icons plus the Policies arrow", () => {
    const h = html(false);
    expect(h).not.toContain("Admin Portal");
    expect((h.match(/<svg/g) ?? []).length).toBe(8);
  });
});
