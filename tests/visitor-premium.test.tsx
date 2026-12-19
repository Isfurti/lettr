import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const state = vi.hoisted(() => ({
  country: null as string | null,
  session: null as unknown,
  open: true,
  inr: true,
  renewing: false,
}));

vi.mock("@/lib/auth", () => ({ auth: async () => state.session }));
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers(state.country ? { "x-vercel-ip-country": state.country } : {}),
}));
vi.mock("next-auth/react", () => ({
  useSession: () => ({ status: "unauthenticated", data: null }),
  SessionProvider: ({ children }: { children: unknown }) => children,
}));
vi.mock("@/lib/razorpay", () => ({
  razorpayConfigured: () => state.open,
  currencyAllowed: (c: string) => (state.inr ? c === "INR" : true),
  subscriptionsEnabled: () => state.renewing,
}));

import { FREE_SUGGESTED_PER_DAY } from "@/lib/limits";
import PricingPage from "@/app/pricing/page";
import { billingLine } from "@/components/pricing/VisitorPremium";

async function html() {
  return renderToStaticMarkup(await PricingPage());
}

beforeEach(() => {
  state.country = null;
  state.session = null;
  state.open = true;
  state.inr = true;
  state.renewing = false;
});

describe("the pricing page for a visitor", () => {
  it("shows the designed top: hero, three feature cards, two plans, Free stays free", async () => {
    state.country = "IN";
    const h = await html();
    expect(h).toContain("AI help for every application.");
    for (const t of [
      "Tailor my resume",
      "Cover letters",
      "Interview practice",
      "Choose a plan",
      "Monthly",
      "Every 3 months",
      "Free stays free",
    ]) {
      expect(h).toContain(t);
    }
    expect(h).toContain(`${FREE_SUGGESTED_PER_DAY} suggested jobs a day`);
    expect(h).toContain('href="/pricing/compare"');
    expect(h).toContain('id="compare"');
  });

  it("leaves out the AI fit label, which does not exist", async () => {
    const h = await html();
    expect(h).not.toMatch(/fit label/i);
  });

  it("shows the visitor's own country's price and currency, before sign-in", async () => {
    state.country = "IN";
    expect(await html()).toContain("₹1,460");
    state.country = "GB";
    expect(await html()).toContain("£20.20");
    state.country = null;
    expect(await html()).toContain("$25.60");
  });

  it("says incl. GST only where the price has GST", async () => {
    state.country = "IN";
    expect(await html()).toContain("incl. GST<");
    state.country = "GB";
    expect(await html()).not.toContain("incl. GST<");
  });

  it("states the refund rule the refund policy gives, and not a blanket 'no refunds'", async () => {
    const h = await html();
    expect(h).toContain(
      "No refunds, except a charge made twice or by mistake. Tell us within 7 days.",
    );
    expect(h).not.toContain("Lettr does not give refunds");
  });

  it("sends Upgrade to sign-up and back to this page when payments are open", async () => {
    state.country = "IN";
    const h = await html();
    expect(
      h.match(/href="\/signup\?continue=pricing"[^>]*>Upgrade</g),
    ).toHaveLength(2);
  });

  it("does not send anyone to sign up when payments are closed or not open in their country", async () => {
    state.open = false;
    expect(await html()).toContain("Opens at launch");
    state.open = true;
    state.country = "GB";
    const h = await html();
    expect(h).toContain("Coming soon in your country");
    expect(h).not.toContain(">Upgrade<");
  });

  it("names the currency honestly and mentions tax only where there is GST", async () => {
    state.country = "NG";
    let h = await html();
    expect(h).toContain("Prices are in US dollars.");
    expect(h.split(">Questions<")[0]).not.toMatch(/GST/); // the questions further down still talk about invoices
    state.country = "DE";
    h = await html();
    expect(h).toContain("€22.90");
    expect(h).toContain("Prices are in EUR.");
    state.country = "IN";
    expect(await html()).toContain("Prices are in INR, including GST.");
  });

  it("explains a closed or India-only Premium in words, with no sign-up link", async () => {
    state.open = false;
    let h = await html();
    expect(h).toContain("Premium opens soon.");
    expect(h).not.toContain("/signup?continue=pricing");
    state.open = true;
    state.country = "GB";
    h = await html();
    expect(h).toContain("Premium can be bought from India for now.");
    expect(h).not.toContain("/signup?continue=pricing");
  });

  it("words the plans for a renewing Premium too", async () => {
    state.country = "IN";
    state.renewing = true;
    const h = await html();
    expect(h).toContain("Billed every month. Cancel any time.");
    expect(h).toContain("Billed every 3 months. Cancel any time.");
  });

  it("has a Start free button next to See plans", async () => {
    const h = await html();
    expect(h).toContain('href="/signup"');
  });

  it("shows the public header to a visitor, with no member search bar", async () => {
    const h = await html();
    expect(h).not.toContain('id="member-search"');
    expect(h).toContain('aria-label="Lettr, go to Home"');
    expect(h).toContain(">Join free</a>");
  });

  it("has one h1", async () => {
    expect((await html()).match(/<h1[ >]/g)).toHaveLength(1);
  });

  it("shows the Free and Premium table on the page, links to the Compare plans page, and keeps the questions below, with no sign-up banner", async () => {
    const h = await html();
    expect(h).toContain("Compare plans");
    expect(h).toContain('id="compare"');
    expect(h).toContain("Free and Premium");
    expect(h).toContain("What you get");
    expect(h).toContain("Suggested jobs each day");
    expect(h.indexOf("What you get")).toBeLessThan(h.indexOf(">Questions<"));
    expect(h).toContain("Questions");
    expect(h).not.toContain("Ready to write your next chapter");
  });

  it("does not show the visitor view to a member", async () => {
    state.session = { user: { id: "nobody", email: "m@example.com" } };
    // A member sees the member view. Their user row does not exist in this test, so it is drawn with the visitor's prices.
    const h = await html();
    expect(h).toContain("Choose a plan");
    // The header's button now says Join free; the visitor hero's Start free button is the one a member must not see.
    expect(h.slice(h.indexOf("AI help for every application."))).not.toContain(
      "Start free",
    );
    expect(h).not.toContain("Priced for your country");
  });
});

describe("billing line", () => {
  it("only promises cancelling when the plan renews", () => {
    expect(billingLine("monthly", true)).toBe(
      "Billed every month. Cancel any time.",
    );
    expect(billingLine("quarter", true)).toBe(
      "Billed every 3 months. Cancel any time.",
    );
    expect(billingLine("monthly", false)).toBe(
      "Pay once for 1 month. No auto-renewal.",
    );
    expect(billingLine("quarter", false)).toBe(
      "Pay once for 3 months. No auto-renewal.",
    );
  });
});
