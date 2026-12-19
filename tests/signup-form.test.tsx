import { describe, it, expect, afterAll, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import pool, { getUserByEmail } from "@/lib/db";
import { POST } from "@/app/api/auth/register/route";
import {
  errorSummary,
  validateSignup,
  SIGNUP_MESSAGES,
} from "@/lib/signup-form";
import SignupPage from "@/app/signup/page";

vi.mock("next/navigation", async (orig) => ({
  ...(await orig<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/signup",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next-auth/react", () => ({
  useSession: () => ({ status: "unauthenticated" }),
  signIn: vi.fn(),
  signOut: vi.fn(),
  getProviders: async () => ({}),
}));

afterAll(async () => {
  await pool.query("DELETE FROM users WHERE email LIKE 'signup-%@example.com'");
  await pool.end();
});

const good = {
  name: "Priya Sharma",
  email: "priya@example.com",
  password: "longenough1",
  ageConfirmed: true,
};

describe("sign-up rules", () => {
  it("accepts a complete form", () => {
    expect(validateSignup(good)).toEqual({});
    expect(errorSummary({})).toBeNull();
  });

  it("gives the design's words for each missing field", () => {
    const e = validateSignup({
      name: "Priya",
      email: "priya",
      password: "",
      ageConfirmed: false,
    });
    expect(e.email).toBe("Enter a full email address, like name@example.com.");
    expect(e.password).toBe("Choose a password.");
    expect(e.age).toBe("Tick this box to continue.");
    expect(e.name).toBeUndefined();
    expect(errorSummary(e)).toBe("Fix the 3 things marked below.");
  });

  it("says 'thing' for one problem", () => {
    expect(errorSummary({ age: "x" })).toBe("Fix the 1 thing marked below.");
  });

  it("flags a blank or whitespace name, a short password and an over-long one", () => {
    expect(validateSignup({ ...good, name: "   " }).name).toBe(
      SIGNUP_MESSAGES.name,
    );
    expect(validateSignup({ ...good, name: "x".repeat(121) }).name).toBe(
      SIGNUP_MESSAGES.name,
    );
    expect(validateSignup({ ...good, password: "short" }).password).toBe(
      SIGNUP_MESSAGES.passwordShort,
    );
    expect(
      validateSignup({ ...good, password: "x".repeat(201) }).password,
    ).toBe(SIGNUP_MESSAGES.passwordLong);
  });

  it("treats anything but a real true as not ticked", () => {
    expect(
      validateSignup({ ...good, ageConfirmed: "yes" as unknown as boolean })
        .age,
    ).toBe(SIGNUP_MESSAGES.age);
    expect(
      validateSignup({
        name: good.name,
        email: good.email,
        password: good.password,
      }).age,
    ).toBe(SIGNUP_MESSAGES.age);
  });
});

function request(body: unknown) {
  return new Request("http://localhost/api/auth/register", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-forwarded-for": `10.0.0.${Math.floor(Math.random() * 250)}`,
    },
    body: JSON.stringify(body),
  });
}

describe("POST /api/auth/register", () => {
  it("creates the account when the age box is ticked", async () => {
    const email = `signup-${randomUUID()}@example.com`;
    const res = await POST(request({ ...good, email }));
    expect(res.status).toBe(201);
    expect(await getUserByEmail(email)).toBeTruthy();
  });

  it("refuses a request without the age box, field by field, and creates nothing", async () => {
    const email = `signup-${randomUUID()}@example.com`;
    const res = await POST(
      request({ name: good.name, email, password: good.password }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).fields).toEqual({ age: SIGNUP_MESSAGES.age });
    expect(await getUserByEmail(email)).toBeFalsy();
  });

  it("treats padded input the way the form does: trims it, and saves the email in lower case", async () => {
    const tag = randomUUID();
    const res = await POST(
      request({
        ...good,
        name: "  Priya  ",
        email: `  Signup-${tag}@Example.com  `,
      }),
    );
    expect(res.status).toBe(201);
    const user = await getUserByEmail(`signup-${tag}@example.com`);
    expect(user?.name).toBe("Priya");
  });

  it("answers a body that is not an object with the field errors, not a crash", async () => {
    for (const body of [null, "x", 5, []]) {
      const res = await POST(request(body));
      expect(res.status).toBe(400);
      expect((await res.json()).fields.age).toBe(SIGNUP_MESSAGES.age);
    }
  });

  it("refuses ageConfirmed that is not exactly true", async () => {
    const email = `signup-${randomUUID()}@example.com`;
    const res = await POST(request({ ...good, email, ageConfirmed: "true" }));
    expect(res.status).toBe(400);
    expect(await getUserByEmail(email)).toBeFalsy();
  });

  it("returns every wrong field at once", async () => {
    const res = await POST(
      request({ name: "", email: "nope", password: "", ageConfirmed: false }),
    );
    expect(res.status).toBe(400);
    expect(Object.keys((await res.json()).fields).sort()).toEqual([
      "age",
      "email",
      "name",
      "password",
    ]);
  });

  it("answers an address that already has an account with a message for the email field", async () => {
    const email = `signup-${randomUUID()}@example.com`;
    expect((await POST(request({ ...good, email }))).status).toBe(201);
    const again = await POST(request({ ...good, email }));
    expect(again.status).toBe(409);
    expect((await again.json()).fields.email).toBe(SIGNUP_MESSAGES.exists);
  });
});

describe("sign-up page", () => {
  const html = renderToStaticMarkup(<SignupPage />);

  it("uses the design's headline and fields", () => {
    expect(html).toContain("Join Lettr free");
    expect(html).toContain(
      "Jobs, a resume that fits each one, and a tracker that keeps every application in order.",
    );
    for (const label of [
      "Full name",
      "Email",
      "Password",
      "Create account",
      "Already a member?",
    ])
      expect(html).toContain(label);
  });

  it("has the 16-or-older box and the profile note in today's words", () => {
    expect(html).toContain(
      "I am 16 or older. If you are 16 or 17, your profile stays hidden from other members until you turn 18.",
    );
    expect(html).toContain(
      "You can share a profile page with other Lettr members. Nothing is shared unless you make one.",
    );
    expect(html).not.toContain("Hide my profile");
  });

  it("leaves out the keep-history box and any price", () => {
    expect(html).not.toContain("Keep my resume versions");
    expect(html).not.toMatch(/₹|\$\d/);
  });

  it("links the terms and privacy pages and shows no error before a try", () => {
    expect(html).toContain('href="/terms"');
    expect(html).toContain('href="/privacy"');
    expect(html).not.toContain("marked below");
  });
});
