import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ForgotPasswordPage from "@/app/forgot-password/page";
import { ResetLinkSent } from "@/components/auth/ResetLinkSent";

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
    expect(render()).not.toMatch(/<button[^>]*\sdisabled=""/);
    expect(render()).toContain("Send it again");
    const waiting = render({ wait: 12 });
    expect(waiting).toMatch(/<button[^>]*\sdisabled=""/);
    expect(waiting).toContain("Send it again (12s)");
  });

  it("confirms a second send only during the wait, and shows an error in an alert", () => {
    expect(render({ resent: true, wait: 30 })).toContain("Sent again.");
    expect(render({ resent: true, wait: 0 })).not.toContain("Sent again.");
    expect(render({ error: "Couldn't reach the server." })).toContain(
      'role="alert"',
    );
  });
});
