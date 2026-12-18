import { describe, it, expect, vi, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import pool, { createUser } from "@/lib/db";

// AI is Premium only since 18 Dec 2026. Every AI route must turn away visitors and free accounts before any AI runs.
const aiCalls: string[] = [];
vi.mock("@/lib/ai", async (orig) => {
  const real = await orig<typeof import("@/lib/ai")>();
  const spy = (name: string) => async () => {
    aiCalls.push(name);
    throw new Error("AI must not run in this test");
  };
  return {
    ...real,
    polishBullet: spy("polishBullet"),
    generateSummary: spy("generateSummary"),
    extractResumeFromText: spy("extractResumeFromText"),
    generateExampleResume: spy("generateExampleResume"),
    generateCoverLetter: spy("generateCoverLetter"),
    atsAnalystAdvice: spy("atsAnalystAdvice"),
    generateInterviewQuestions: spy("generateInterviewQuestions"),
  };
});

let signedIn: { id: string; email: string } | null = null;
vi.mock("@/lib/auth", () => ({
  auth: async () => (signedIn ? { user: signedIn } : null),
}));

const users: string[] = [];
async function member(created = new Date()) {
  const id = randomUUID();
  users.push(id);
  const email = `pai-${id}@example.com`;
  await createUser({ id, email, passwordHash: "x" });
  await pool.query(
    "UPDATE users SET plan = 'free', created_at = $2 WHERE id = $1",
    [id, created],
  );
  return { id, email };
}
afterAll(async () => {
  await pool.query("DELETE FROM rate_limit_events WHERE user_id = ANY($1)", [
    users,
  ]);
  await pool.query("DELETE FROM users WHERE id = ANY($1)", [users]);
  await pool.end();
});

const json = (body: unknown) =>
  new Request("http://x/api", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const form = () => {
  const f = new FormData();
  f.append(
    "file",
    new File(
      ["Jane Doe\nAnalyst at Acme, 2020 to 2024, built dashboards"],
      "cv.txt",
      { type: "text/plain" },
    ),
  );
  return new Request("http://x/api", { method: "POST", body: f });
};
const resume = {
  contact: { fullName: "Jane" },
  summary: "",
  experience: [],
  education: [],
  skills: [],
};

const routes: { name: string; call: () => Promise<Response> }[] = [
  {
    name: "rewrite a summary",
    call: async () =>
      (await import("@/app/api/ai/generate-summary/route")).POST(
        json({
          experience: [
            { role: "Analyst", company: "Acme", bullets: ["Built dashboards"] },
          ],
          skills: ["SQL"],
          targetRole: "Analyst",
        }),
      ),
  },
  {
    name: "start a practice interview",
    call: async () =>
      (await import("@/app/api/interview/route")).POST(
        json({ role: "Data Analyst" }),
      ),
  },
  {
    name: "rewrite a bullet",
    call: async () =>
      (await import("@/app/api/ai/generate-bullets/route")).POST(
        json({ roughBullet: "built dashboards for sales", role: "Analyst" }),
      ),
  },
  {
    name: "cover letter",
    call: async () =>
      (await import("@/app/api/ai/cover-letter/route")).POST(
        json({
          resume,
          jobDescription: "We need an analyst who knows SQL and Excel.",
        }),
      ),
  },
  {
    name: "ATS analyst",
    call: async () =>
      (await import("@/app/api/ai/ats-analyst/route")).POST(
        json({ resume, template: "classic" }),
      ),
  },
  {
    name: "resume import",
    call: async () =>
      (await import("@/app/api/resumes/import/route")).POST(form()),
  },
  {
    name: "resume checker",
    call: async () =>
      (await import("@/app/api/check-resume/route")).POST(form()),
  },
  {
    name: "example resume",
    call: async () =>
      (await import("@/app/api/ai/example/route")).POST(
        json({ brief: "Data analyst, 3 years, Pune" }),
      ),
  },
];

async function premium() {
  const m = await member();
  await pool.query("UPDATE users SET plan = 'pro' WHERE id = $1", [m.id]);
  return m;
}

describe("AI routes are Premium only", () => {
  for (const r of routes) {
    it(`${r.name}: a free account gets 402 with a Premium message, and no AI runs`, async () => {
      aiCalls.length = 0;
      signedIn = await member();
      const res = await r.call();
      expect(res.status).toBe(402);
      const body = await res.json();
      expect(body.upgradeRequired).toBe(true);
      expect(body.error).toMatch(/Premium/);
      expect(aiCalls).toEqual([]);
    });
  }
  it("an older free account (made before 7 Oct 2026) is turned away too", async () => {
    aiCalls.length = 0;
    signedIn = await member(new Date("2026-01-01"));
    for (const r of routes) expect((await r.call()).status, r.name).toBe(402);
    expect(aiCalls).toEqual([]);
  });
  it("visitors are told it is Premium, and no AI runs: checker, examples and the old guest rewrite", async () => {
    aiCalls.length = 0;
    signedIn = null;
    const checker = await (
      await import("@/app/api/check-resume/route")
    ).POST(form());
    expect(checker.status).toBe(401);
    expect((await checker.json()).signup).toBe(true);
    const example = await (
      await import("@/app/api/ai/example/route")
    ).POST(json({ brief: "Data analyst, 3 years, Pune" }));
    expect(example.status).toBe(401);
    const guest = await (
      await import("@/app/api/ai/guest-rewrite/route")
    ).POST();
    expect(guest.status).toBe(402);
    expect((await guest.json()).error).toMatch(/part of Premium/);
    expect(aiCalls).toEqual([]);
  });
  it("a Premium account gets past the gate on every route and reaches the AI", async () => {
    signedIn = await premium();
    for (const r of routes) {
      aiCalls.length = 0;
      const res = await r.call();
      expect(res.status, r.name).not.toBe(402);
      expect(res.status, r.name).not.toBe(401);
      expect(aiCalls.length, r.name).toBeGreaterThan(0);
    }
  });
  it("visitors get 401 on the signed-in AI routes, and no AI runs", async () => {
    aiCalls.length = 0;
    signedIn = null;
    for (const r of routes)
      expect([401, 402], r.name).toContain((await r.call()).status);
    expect(aiCalls).toEqual([]);
  });
  it("a free account asking for the same cover letter twice gets 402 both times (no saved letter handed back)", async () => {
    signedIn = await member();
    const call = routes.find((r) => r.name === "cover letter")!.call;
    expect((await call()).status).toBe(402);
    expect((await call()).status).toBe(402);
  });
  it("the old guest rewrite answers a signed-in member with 400 and runs no AI", async () => {
    aiCalls.length = 0;
    signedIn = await member();
    expect(
      (await (await import("@/app/api/ai/guest-rewrite/route")).POST()).status,
    ).toBe(400);
    expect(aiCalls).toEqual([]);
  });
});
