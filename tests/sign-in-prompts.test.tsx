import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SignInPrompt } from "@/components/jobs/SignInPrompt";
import { VisitorApply } from "@/components/jobs/VisitorApply";
import { VisitorRowIcons } from "@/components/jobs/VisitorRowIcons";
import { JobRow } from "@/components/jobs/JobRow";
import { promptCopy, PROMPT_RETURN_NOTE } from "@/lib/sign-in-prompt";
import {
  afterSignIn,
  jobContinue,
  parseJobContinue,
} from "@/lib/after-sign-in";
import type { FeedJob } from "@/lib/job-feed";

let status: "loading" | "authenticated" | "unauthenticated" = "unauthenticated";
vi.mock("next-auth/react", () => ({
  useSession: () => ({ status }),
  signIn: vi.fn(),
  signOut: vi.fn(),
}));

const SLUG = "data-analyst-pune-abc123";
const job = { title: "Data Analyst", company: "Acme" };

describe("the words of the prompts", () => {
  it("save", () => {
    const c = promptCopy("save", job);
    expect(c.heading).toBe("Sign in to save this job");
    expect(c.body).toBe(
      "Saving puts Data Analyst · Acme in your tracker, so you can come back to it.",
    );
  });

  it("apply says what happens next and makes no promise about the tracker", () => {
    const c = promptCopy("apply", job);
    expect(c.heading).toBe("Sign in to apply");
    expect(c.body).toBe(
      "Applying needs an account. After you sign in, Lettr opens Acme's own page for Data Analyst.",
    );
    expect(c.body).not.toContain("tracker");
  });

  it("hide", () => {
    const c = promptCopy("hide", job);
    expect(c.heading).toBe("Sign in to hide this job");
    expect(c.body).toBe(
      "Hiding a job teaches Lettr what you do not want to see, so it is kept in your account.",
    );
  });
});

describe("the prompt", () => {
  const html = (action: "save" | "apply" | "hide") =>
    renderToStaticMarkup(
      <SignInPrompt
        action={action}
        slug={SLUG}
        title="Data Analyst"
        company="Acme"
        onClose={() => {}}
      />,
    );

  it("is a labelled modal dialog with Not now, Join free and Sign in", () => {
    const h = html("save");
    expect(h).toContain('role="dialog"');
    expect(h).toContain('aria-modal="true"');
    expect(h).toContain('aria-labelledby="signin-prompt-h"');
    for (const t of ["Not now", "Join free", "Sign in", PROMPT_RETURN_NOTE])
      expect(h).toContain(t);
  });

  it("sends both links back to the same job and the same step", () => {
    for (const a of ["save", "apply", "hide"] as const) {
      const h = html(a);
      expect(h).toContain(`/signup?continue=job%3A${SLUG}%3A${a}`);
      expect(h).toContain(`/login?continue=job%3A${SLUG}%3A${a}`);
      expect(afterSignIn(jobContinue(SLUG, a))).toBe(
        `/jobs/${SLUG}?action=${a}`,
      );
    }
  });

  it("draws nothing for a slug that is not valid", () => {
    expect(
      renderToStaticMarkup(
        <SignInPrompt
          action="save"
          slug="https://evil.example"
          title="x"
          company="y"
          onClose={() => {}}
        />,
      ),
    ).toBe("");
    expect(parseJobContinue("job:x:delete")).toBeNull();
  });
});

describe("Apply and the row icons", () => {
  it("Apply stays a real link to the employer", () => {
    const h = renderToStaticMarkup(
      <VisitorApply
        href="https://acme.example/jobs/1"
        label="Apply"
        className="b"
        slug={SLUG}
        title="Data Analyst"
        company="Acme"
      />,
    );
    expect(h).toContain('href="https://acme.example/jobs/1"');
    expect(h).toContain('rel="nofollow noopener noreferrer"');
  });

  it("a visitor row gets Save and Hide icons; a member or an unknown session gets none", () => {
    const draw = (s: typeof status, signedIn = false) => {
      status = s;
      return renderToStaticMarkup(
        <VisitorRowIcons
          slug={SLUG}
          title="Data Analyst"
          company="Acme"
          serverSignedIn={signedIn}
        />,
      );
    };
    const visitor = draw("unauthenticated");
    expect(visitor).toContain('aria-label="Save Data Analyst"');
    expect(visitor).toContain('aria-label="Hide Data Analyst"');
    expect(draw("authenticated")).toBe("");
    expect(draw("loading")).toContain("Save Data Analyst"); // the server already said nobody is signed in: icons in the first paint
    expect(draw("unauthenticated", true)).toBe(""); // the server said a member is looking
  });

  it("the search row keeps its link to the job and to the employer", () => {
    status = "unauthenticated";
    const j = {
      slug: SLUG,
      title: "Data Analyst",
      companyName: "Acme",
      place: "Pune",
      mode: "Hybrid",
      salary: "₹6–9 LPA",
      postedShort: "2 hours ago",
      sourceText: "Company site",
      sourceLabel: "Acme",
      sourceHref: "https://acme.example",
      applyUrl: "https://acme.example/jobs/1",
      applyLabel: "Apply",
      skillMatch: null,
    } as unknown as FeedJob;
    const h = renderToStaticMarkup(<JobRow job={j} signedIn={false} />);
    expect(renderToStaticMarkup(<JobRow job={j} signedIn />)).not.toContain(
      "Save Data Analyst",
    );
    expect(h).toContain(`href="/jobs/${SLUG}"`);
    expect(h).toContain('href="https://acme.example/jobs/1"');
    expect(h).toContain('aria-label="Save Data Analyst"');
  });
});
