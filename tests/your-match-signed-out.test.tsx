import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { YourMatch } from "@/components/jobs/YourMatch";
import {
  afterSignIn,
  jobContinue,
  parseJobContinue,
} from "@/lib/after-sign-in";
import { matchSkills } from "@/lib/job-match";

let status: "loading" | "authenticated" | "unauthenticated" = "unauthenticated";
vi.mock("next-auth/react", () => ({
  useSession: () => ({ status }),
  signIn: vi.fn(),
  signOut: vi.fn(),
}));

function render(skillCount: number, s: typeof status = "unauthenticated") {
  status = s;
  return renderToStaticMarkup(
    <YourMatch slug="data-analyst-pune-abc123" skillCount={skillCount} />,
  );
}

describe("Your match, signed out", () => {
  it("invites a visitor to sign in, and brings them back to the same job", () => {
    const html = render(4);
    expect(html).toContain("Your match");
    expect(html).toMatch(
      /Sign in to see how many of this job(&#x27;|')s skills you have\./,
    );
    expect(html).toContain(
      'href="/login?continue=job%3Adata-analyst-pune-abc123%3Amatch"',
    );
  });

  it("stays out of sight when the job names too few skills to compare", () => {
    expect(render(2)).toBe("");
    expect(render(0)).toBe("");
  });

  it("keeps room, with nothing readable in it, while the browser finds out who is looking and a member's match loads", () => {
    for (const s of ["loading", "authenticated"] as const) {
      const html = render(5, s);
      expect(html).toContain('aria-hidden="true"');
      expect(html).not.toContain("Your match");
    }
  });

  it("keeps no room for a job with too few skills", () => {
    for (const s of ["loading", "authenticated", "unauthenticated"] as const)
      expect(render(1, s)).toBe("");
  });
});

describe("the match sign-in return", () => {
  it("sends the visitor back to the job after signing in", () => {
    expect(afterSignIn("job:data-analyst-pune-abc123:match")).toBe(
      "/jobs/data-analyst-pune-abc123?action=match",
    );
    expect(jobContinue("data-analyst-pune-abc123", "match")).toBe(
      "job:data-analyst-pune-abc123:match",
    );
    expect(parseJobContinue("job:x:other")).toBeNull();
  });

  it("compares the same number of skills as the card promises", () => {
    expect(matchSkills(["sql", "excel"], ["sql"])).toBeNull();
    expect(matchSkills(["sql", "excel", "power bi"], ["SQL"])?.of).toBe(3);
    expect(matchSkills(["a1", "b2", "c3", "d4", "e5", "f6"], ["a1"])?.of).toBe(
      5,
    );
  });
});
