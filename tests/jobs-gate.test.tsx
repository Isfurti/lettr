import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { afterSignIn, jobContinue, parseJobContinue } from "@/lib/after-sign-in";

vi.mock("@/components/OAuthButtons", () => ({ OAuthButtons: ({ callbackUrl }: { callbackUrl: string }) => <i data-cb={callbackUrl} /> }));
let status = "unauthenticated";
vi.mock("next-auth/react", () => ({ useSession: () => ({ status }) }));

const SLUG = "senior-data-analyst-acme-0a1b2c3d4e";

describe("the return address for a job action", () => {
  it("sends each action back to the same job", () => {
    expect(afterSignIn(`job:${SLUG}:save`)).toBe(`/jobs/${SLUG}?action=save`);
    expect(afterSignIn(`job:${SLUG}:tailor`)).toBe(`/jobs/${SLUG}?action=tailor`);
    expect(afterSignIn(`job:${SLUG}:alert`)).toBe(`/jobs/${SLUG}?action=alert`);
    expect(jobContinue(SLUG, "save")).toBe(`job:${SLUG}:save`);
    expect(parseJobContinue(`job:${SLUG}:save`)).toEqual({ slug: SLUG, action: "save" });
  });

  it("falls back to the dashboard for anything that does not fit exactly", () => {
    const hostile = [
      "job:https://evil.example:save",
      "job://evil.example/x:save",
      "job:../../admin:save",
      "job:..%2F..%2Fadmin:save",
      "job:a/b:save",
      "job:a\\b:save",
      `job:${SLUG}:delete`,
      `job:${SLUG}:SAVE`,
      `job:${SLUG}:save:extra`,
      `job:${SLUG}`,
      `job::save`,
      `job:${SLUG}:save\n`,
      `job:${SLUG}:save\r\nLocation: https://evil.example`,
      ` job:${SLUG}:save`,
      `JOB:${SLUG}:save`,
      `job:${SLUG.toUpperCase()}:save`,
      `job:-bad-start:save`,
      `job:bad--double:save`,
      `job:bad-end-:save`,
      `job:${"a".repeat(161)}:save`,
      `job:${SLUG}?x=1:save`,
      `job:${SLUG}#frag:save`,
      `job:${SLUG}%00:save`,
      `job:ünï-code:save`,
      "javascript:alert(1)",
      "//evil.example",
      "https://evil.example",
      "",
    ];
    for (const h of hostile) {
      expect(parseJobContinue(h), h).toBeNull();
      expect(afterSignIn(h), h).toBe("/home");
    }
    expect(afterSignIn(null)).toBe("/home");
    expect(afterSignIn(undefined)).toBe("/home");
    expect(jobContinue("bad slug", "save")).toBeNull();
    expect(jobContinue(SLUG, "nope")).toBeNull();
  });

  it("whatever is passed in, the result is a path on this site", () => {
    const inputs = ["job:x:save", `job:${SLUG}:tailor`, "a:b:c", "%2F%2Fevil", "job:%0d%0a:save", "job:" + "-".repeat(10) + ":save"];
    for (const i of inputs) expect(afterSignIn(i)).toMatch(/^\/[a-z]/);
  });

  it("keeps the older fixed destinations", () => {
    expect(afterSignIn("pricing")).toBe("/pricing");
    expect(afterSignIn("builder")).toBe("/dashboard?draft=save");
    expect(afterSignIn("alerts")).toBe("/jobs/alerts");
  });
});

describe("the sign-up prompt", () => {
  it("names the action and carries the return address on every way in", async () => {
    const { GatePrompt } = await import("@/components/jobs/JobActions");
    const html = renderToStaticMarkup(<GatePrompt slug={SLUG} action="save" />);
    expect(html).toContain("Sign up to save this job");
    expect(html).toContain(`/signup?continue=job%3A${SLUG}%3Asave`);
    expect(html).toContain(`/login?continue=job%3A${SLUG}%3Asave`);
    expect(html).toContain(`data-cb="/jobs/${SLUG}?action=save"`);
    expect(renderToStaticMarkup(<GatePrompt slug={SLUG} action="tailor" />)).toContain("Sign up to tailor your resume to this job");
    expect(renderToStaticMarkup(<GatePrompt slug={SLUG} action="alert" />)).toContain("Sign up to create a job alert");
  });

  it("shows nothing for a slug that is not valid", async () => {
    const { GatePrompt } = await import("@/components/jobs/JobActions");
    expect(renderToStaticMarkup(<GatePrompt slug="https://evil.example" action="save" />)).toBe("");
  });
});

describe("Save, Tailor and Create alert on the job page", () => {
  it("are offered to a signed-out visitor, and to nobody while the session is unknown", async () => {
    const { JobActions } = await import("@/components/jobs/JobActions");
    status = "unauthenticated";
    const out = renderToStaticMarkup(<JobActions slug={SLUG} title="Designer" country="IN" company="Acme" applyUrl="https://acme.example/jobs/1" applyLabel="Apply on Acme" />);
    expect(out).toContain("Save job");
    expect(out).toContain("Tailor my resume");
    expect(out).toContain("Create alert");
    expect(out).not.toContain("Sign up to"); // the prompt opens on click
    status = "loading";
    expect(renderToStaticMarkup(<JobActions slug={SLUG} title="Designer" country="IN" company="Acme" applyUrl="https://acme.example/jobs/1" applyLabel="Apply on Acme" />)).toBe("");
  });
});
