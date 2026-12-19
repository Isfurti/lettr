import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";

const state = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  sub: undefined as Record<string, unknown> | undefined,
  open: true,
  renewing: true,
}));

vi.mock("@/lib/auth", () => ({
  auth: async () => ({ user: { id: "u1", email: "m@example.com" } }),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next-auth/react", () => ({
  useSession: () => ({ status: "authenticated", data: { user: { id: "u1" } } }),
  SessionProvider: ({ children }: { children: unknown }) => children,
}));
vi.mock("@/lib/db", () => ({
  getUserById: async () => state.user,
  getActiveSubscriptionForUser: async () => state.sub,
}));
vi.mock("@/lib/user-region", () => ({
  ensureUserRegion: async (u: unknown) => u,
}));
vi.mock("@/lib/razorpay", () => ({
  razorpayConfigured: () => state.open,
  currencyAllowed: () => true,
  subscriptionsEnabled: () => state.renewing,
}));
vi.mock("@/components/ProCheckoutButton", () => ({
  ProCheckoutButton: (p: {
    plan: string;
    state: string;
    mode?: string;
    label: string;
  }) =>
    createElement(
      "button",
      {
        "data-btn": "",
        "data-plan": p.plan,
        "data-state": p.state,
        "data-mode": p.mode,
      },
      p.label,
    ),
}));

import PricingPage from "@/app/pricing/page";

const IN = {
  id: "u1",
  email: "m@example.com",
  country_code: "IN",
  pricing_tier: "full",
};
const FUTURE = "2027-01-10T00:00:00Z";

async function html() {
  return renderToStaticMarkup(await PricingPage());
}
const buttons = (h: string) =>
  [
    ...h.matchAll(
      /<button data-btn="" data-plan="(\w+)" data-state="([\w-]+)"(?: data-mode="(\w+)")?>([^<]*)</g,
    ),
  ].map((m) => ({
    plan: m[1],
    state: m[2],
    mode: m[3],
    label: m[4],
  }));

beforeEach(() => {
  state.user = { ...IN, plan: "free", pro_until: null };
  state.sub = undefined;
  state.open = true;
  state.renewing = true;
});

// The status mapping decides who may buy, so each state is checked through the real page.
describe("the pricing page for each kind of member", () => {
  it("a Free member can upgrade, and the plan renews when Premium renews", async () => {
    const h = await html();
    expect(h).toContain("Choose a plan");
    expect(buttons(h)).toEqual([
      { plan: "monthly", state: "ready", mode: "auto", label: "Upgrade" },
      { plan: "quarter", state: "ready", mode: "auto", label: "Upgrade" },
    ]);
  });

  it("buys a one-time pass when Premium does not renew", async () => {
    state.renewing = false;
    expect(buttons(await html()).map((b) => b.mode)).toEqual(["pass", "pass"]);
  });

  it("Premium given by the team has nothing to buy", async () => {
    state.user = { ...IN, plan: "pro", pro_until: null };
    const h = await html();
    expect(h).toContain("You have Premium from the Lettr team.");
    expect(buttons(h)).toEqual([]);
  });

  it("a member on a renewing plan sees it as the current plan and cannot buy another", async () => {
    state.user = { ...IN, plan: "pro", pro_until: FUTURE };
    state.sub = {
      plan_id: "quarter",
      status: "active",
      cancel_at_cycle_end: false,
      current_end: FUTURE,
    };
    const h = await html();
    expect(h).toContain("Your plan");
    expect(h.match(/Current plan/g)).toHaveLength(1);
    expect(h).toContain("Renews on 10 Jan 2027.");
    expect(buttons(h)).toEqual([]);
  });

  it("a member whose renewal failed is told so, and cannot buy another plan", async () => {
    state.user = { ...IN, plan: "pro", pro_until: FUTURE };
    state.sub = {
      plan_id: "monthly",
      status: "pending",
      cancel_at_cycle_end: false,
      current_end: FUTURE,
    };
    const h = await html();
    expect(h).toContain("Your last payment did not go through.");
    expect(buttons(h)).toEqual([]);
  });

  it("a plan set to stop at the end of the period is paid time: the member can pick a plan after it ends", async () => {
    state.user = { ...IN, plan: "pro", pro_until: FUTURE };
    state.sub = {
      plan_id: "monthly",
      status: "active",
      cancel_at_cycle_end: true,
      current_end: FUTURE,
    };
    const h = await html();
    expect(h).toContain("You&#x27;re on Premium until 10 Jan 2027.");
    expect(h).toContain("You can pick a plan after that.");
    expect(buttons(h).map((b) => b.state)).toEqual(["has-pro", "has-pro"]);
    expect(h).not.toContain("Current plan");
  });

  it("a one-time pass can add time when Premium does not renew", async () => {
    state.renewing = false;
    state.user = { ...IN, plan: "pro", pro_until: FUTURE };
    const h = await html();
    expect(h).toContain("Buying now adds the time after that.");
    expect(buttons(h)).toEqual([
      { plan: "monthly", state: "ready", mode: "pass", label: "Add 1 month" },
      { plan: "quarter", state: "ready", mode: "pass", label: "Add 3 months" },
    ]);
  });

  it("when payments are closed a pass member is not told to buy", async () => {
    state.open = false;
    state.user = { ...IN, plan: "pro", pro_until: FUTURE };
    const h = await html();
    expect(h).not.toContain("Buying now");
    expect(buttons(h).map((b) => b.state)).toEqual(["closed", "closed"]);
  });

  it("a member on the old yearly plan gets no current-plan card, only the way to manage it", async () => {
    state.user = { ...IN, plan: "pro", pro_until: FUTURE };
    state.sub = {
      plan_id: "yearly",
      status: "active",
      cancel_at_cycle_end: false,
      current_end: FUTURE,
    };
    const h = await html();
    expect(h).not.toContain("Current plan");
    expect(h).toContain("yearly plan");
    expect(h).toContain('href="/dashboard#plan"');
    expect(buttons(h)).toEqual([]);
  });

  it("shows the member header, not the public one", async () => {
    const h = await html();
    expect(h).toContain('id="member-search"');
    expect(h).not.toContain("Start free");
  });

  it("shows the Free and Premium table above the questions, with no sign-up banner", async () => {
    const h = await html();
    expect(h).toContain("Questions");
    expect(h).toContain("What you get");
    expect(h.indexOf("What you get")).toBeLessThan(h.indexOf(">Questions<"));
    expect(h).not.toContain("Ready to write your next chapter");
  });
});
