import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ForgotPasswordPage from "@/app/forgot-password/page";
import { ResetLinkSent, resetView } from "@/components/auth/ResetLinkSent";

vi.mock("next/navigation", async (orig) => ({
  ...(await orig<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/forgot-password",
}));
vi.mock("next-auth/react", () => ({
  useSession: () => ({ status: "unauthenticated" }),
  signIn: vi.fn(),
  signOut: vi.fn(),
}));

describe("forgot password page", () => {
  const html = renderToStaticMarkup(<ForgotPasswordPage />);

  it("uses the design's words", () => {
    expect(html).toContain("Reset your password");
    expect(html).toContain(
      "Enter the email you joined with. We will send you a link to choose a new password.",
    );
    expect(html).toContain("Send reset link");
    expect(html).toContain("Back to sign in");
    expect(html).not.toContain("Back to login");
  });

  it("labels the email field and shows no error before a try", () => {
    expect(html).toMatch(/<label[^>]*for="forgot-email"[^>]*>Email<\/label>/);
    expect(html).not.toContain("full email address");
  });

  it("links back to the sign-in page", () => {
    expect(html).toContain('href="/login"');
  });
});

describe("reset link sent", () => {
  const render = (over: Partial<Parameters<typeof ResetLinkSent>[0]> = {}) =>
    renderToStaticMarkup(
      <ResetLinkSent
        email="priya@example.com"
        wait={0}
        sending={false}
        resent={false}
        error={null}
        canResend
        onResend={() => {}}
        {...over}
      />,
    );

  it("says the same careful sentence for any address", () => {
    const html = render();
    expect(html).toContain("Check your email");
    expect(html).toContain("If there is a Lettr account for");
    expect(html).toContain("priya@example.com");
    expect(html).toContain("a reset link is on its way.");
  });

  it("lets the link be sent again once the wait is over, and not before", () => {
    expect(render()).toContain('aria-disabled="false"');
    expect(render()).toContain("Send it again");
    const waiting = render({ wait: 12 });
    expect(waiting).toContain('aria-disabled="true"');
    expect(waiting).toContain("Send it again");
    expect(waiting).toContain("(12s)");
  });

  it("confirms a second send only during the wait, and shows an error in an alert", () => {
    expect(render({ resent: true, wait: 30 })).toContain("Sent again.");
    expect(render({ resent: true, wait: 0 })).not.toContain("Sent again.");
    expect(render({ error: "Couldn't reach the server." })).toContain(
      'role="alert"',
    );
  });
});

describe("which forgot-password screen shows", () => {
  it("stays on 'Check your email' while a second send is on its way", () => {
    expect(resetView("idle", false)).toBe("form");
    expect(resetView("sending", false)).toBe("form");
    expect(resetView("sent", true)).toBe("sent");
    expect(resetView("sending", true)).toBe("sent");
    expect(resetView("idle", true)).toBe("sent");
  });

  it("shows the 'not switched on' screen whenever the server says so", () => {
    expect(resetView("unavailable", false)).toBe("unavailable");
    expect(resetView("unavailable", true)).toBe("unavailable");
  });
});

describe("reset link sent, after the most resends", () => {
  it("drops the button and points to the spam folder and support", () => {
    const html = renderToStaticMarkup(
      <ResetLinkSent
        email="a@b.co"
        wait={0}
        sending={false}
        resent={false}
        error={null}
        canResend={false}
        onResend={() => {}}
      />,
    );
    expect(html).not.toContain("<button");
    expect(html).toContain("Check your spam folder");
  });
});
