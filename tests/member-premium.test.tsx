import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";

const state = vi.hoisted(() => ({
  session: null as unknown,
  user: null as unknown,
}));

// The real button opens Razorpay. Here it only reports what it was given, so the test can check plan, state, mode and label.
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
vi.mock("@/lib/auth", () => ({ auth: async () => state.session }));
vi.mock("@/lib/db", () => ({ getUserById: async () => state.user }));
vi.mock("@/components/PublicNav", () => ({ PublicNav: () => null }));

import {
  MemberPremium,
  currentPlanNote,
  type MemberPlan,
  type MemberStatus,
} from "@/components/pricing/MemberPremium";
import type { CheckoutState } from "@/components/ProCheckoutButton";
import { COMPARE_ROWS } from "@/lib/pricing-compare";
import { FREE_TEMPLATE_IDS, TEMPLATE_IDS } from "@/lib/templates";
import { PLAN_LIMITS, FREE_SUGGESTED_PER_DAY } from "@/lib/limits";
import ComparePlansPage from "@/app/pricing/compare/page";
import sitemap from "@/app/sitemap";

const PLANS: MemberPlan[] = [
  {
    id: "monthly",
    title: "Monthly",
    price: "₹1,460",
    billing: "Billed every month. Cancel any time.",
    addLabel: "Add 1 month",
  },
  {
    id: "quarter",
    title: "Every 3 months",
    price: "₹3,490",
    billing: "Billed every 3 months. Cancel any time.",
    addLabel: "Add 3 months",
  },
];

function view(
  status: MemberStatus,
  opts: {
    checkout?: CheckoutState;
    gst?: boolean;
    currency?: string;
    renewing?: boolean;
  } = {},
) {
  return renderToStaticMarkup(
    createElement(MemberPremium, {
      plans: PLANS,
      checkout: opts.checkout ?? "ready",
      gst: opts.gst ?? true,
      currency: opts.currency ?? "INR",
      status,
      renewing: opts.renewing ?? true,
    }),
  );
}
const buttons = (h: string) => [
  ...h.matchAll(
    /<button data-btn="" data-plan="(\w+)" data-state="([\w-]+)"(?: data-mode="(\w+)")?>([^<]*)</g,
  ),
];

describe("the Premium page for a Free member", () => {
  it("shows the hero, three cards, Choose a plan with two Upgrade buttons, and Free stays free", () => {
    const h = view({ kind: "free" });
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
    expect(h).not.toContain("Current plan");
    expect(h).not.toMatch(/fit label/i);
    expect(h.match(/<h1[ >]/g)).toHaveLength(1);
    expect(buttons(h).map((b) => b[4])).toEqual(["Upgrade", "Upgrade"]);
  });

  it("starts a renewing plan when Premium renews and a one-time pass when it does not", () => {
    expect(
      buttons(view({ kind: "free" }, { renewing: true })).map((b) => b[3]),
    ).toEqual(["auto", "auto"]);
    expect(
      buttons(view({ kind: "free" }, { renewing: false })).map((b) => b[3]),
    ).toEqual(["pass", "pass"]);
  });

  it("hands the checkout state to each button, so closed and India-only Premium stay explained", () => {
    expect(
      buttons(view({ kind: "free" }, { checkout: "closed" })).map((b) => b[2]),
    ).toEqual(["closed", "closed"]);
    expect(view({ kind: "free" }, { checkout: "closed" })).toContain(
      "Premium opens soon.",
    );
    expect(
      view(
        { kind: "free" },
        { checkout: "unavailable", gst: false, currency: "GBP" },
      ),
    ).toContain("Premium can be bought from India for now.");
  });

  it("says incl. GST only where the price has it, and states the refund rule of the refund policy", () => {
    expect(view({ kind: "free" }, { gst: true })).toContain("incl. GST");
    const h = view({ kind: "free" }, { gst: false, currency: "GBP" });
    expect(h).not.toContain("incl. GST");
    expect(h).toContain(
      "No refunds, except a charge made twice or by mistake. Tell us within 7 days.",
    );
    expect(h).not.toContain("Lettr does not give refunds");
  });
});

describe("the Premium page for a Premium member", () => {
  it("marks the renewing plan, says when it renews, links Manage plan, and offers no switch", () => {
    const h = view({
      kind: "renewing",
      plan: "monthly",
      renewsOn: "10 Jan 2027",
    });
    expect(h).toContain("Your plan");
    expect(h).not.toContain("Choose a plan");
    expect(h.match(/Current plan/g)).toHaveLength(1);
    expect(h).toContain("Renews on 10 Jan 2027.");
    expect(h).toContain('href="/dashboard#plan"');
    expect(h).toContain(">Manage plan<");
    expect(buttons(h)).toHaveLength(0);
    expect(h).not.toMatch(/Switch to/);
    expect(h).toContain("Billed every 3 months. Cancel any time.");
  });

  it("marks the 3-month plan when that is the one", () => {
    const h = view({ kind: "renewing", plan: "quarter", renewsOn: null });
    expect(h.indexOf("Current plan")).toBeGreaterThan(
      h.indexOf("Every 3 months"),
    );
    expect(h).toContain("Renews automatically.");
  });

  it("says a failed renewal did not go through", () => {
    const h = view({ kind: "retrying", plan: "monthly" });
    expect(h).toContain("Your last payment did not go through.");
    expect(h).toContain(">Manage plan<");
  });

  it("does not mark a card for the old yearly plan, and still links Manage plan", () => {
    const h = view({
      kind: "renewing",
      plan: "yearly",
      renewsOn: "1 Mar 2027",
    });
    expect(h).not.toContain("Current plan");
    expect(h).toContain("You&#x27;re on the yearly plan.");
    expect(h).toContain("It renews on 1 Mar 2027.");
    expect(h).toContain(">Manage plan<");
  });

  it("lets a one-time pass add time, and says so", () => {
    let h = view(
      { kind: "pass", until: "17 Jan 2027" },
      { checkout: "ready", renewing: false },
    );
    expect(h).toContain("You&#x27;re on Premium until 17 Jan 2027.");
    expect(h).toContain("Buying now adds the time after that.");
    expect(buttons(h).map((b) => b[4])).toEqual([
      "Add 1 month",
      "Add 3 months",
    ]);
    h = view({ kind: "pass", until: "17 Jan 2027" }, { checkout: "has-pro" });
    expect(h).toContain("You can pick a plan after that.");
    expect(buttons(h).map((b) => b[2])).toEqual(["has-pro", "has-pro"]);
  });

  it("still says a failed payment did not go through for a member on the old yearly plan", () => {
    const h = view({ kind: "retrying", plan: "yearly" });
    expect(h).toContain("Your last payment did not go through.");
    expect(h).toContain(">Manage plan<");
    expect(h).not.toContain("Current plan");
  });

  it("only says buying adds time when buying is possible", () => {
    const pass: MemberStatus = { kind: "pass", until: "17 Jan 2027" };
    expect(view(pass, { checkout: "ready" })).toContain(
      "Buying now adds the time after that.",
    );
    for (const checkout of ["closed", "unavailable"] as const) {
      const h = view(pass, { checkout });
      expect(h).toContain("You&#x27;re on Premium until 17 Jan 2027.");
      expect(h).not.toContain("Buying now");
      expect(h).not.toContain("pick a plan after that");
    }
  });

  it("says Premium from the Lettr team has nothing to buy", () => {
    const h = view({ kind: "comped" }, { checkout: "comped" });
    expect(h).toContain("You have Premium from the Lettr team.");
    expect(buttons(h)).toHaveLength(0);
    expect(h).not.toContain("Current plan");
  });

  it("words the line under the current plan", () => {
    expect(currentPlanNote({ kind: "free" })).toBeNull();
    expect(currentPlanNote({ kind: "pass", until: "1 Jan 2027" })).toBeNull();
    expect(currentPlanNote({ kind: "comped" })).toBeNull();
  });
});

describe("Compare plans", () => {
  it("lists the resume rows first, then the rows of the design in order, without the AI fit label", () => {
    expect(COMPARE_ROWS.map((r) => r.feature)).toEqual([
      "Resumes",
      "Templates",
      "PDF download",
      "Word (.docx) download",
      "Job feed and search",
      "Job alerts by email",
      "Suggested jobs each day",
      "Matching by skills",
      "Job tracker",
      "Tailor my resume",
      "Cover letters",
      "Interview practice",
    ]);
  });

  it("tells the truth: the AI rows are Premium only and the numbers are the app's own limits", () => {
    const row = (name: string) => COMPARE_ROWS.find((r) => r.feature === name)!;
    for (const name of [
      "Tailor my resume",
      "Cover letters",
      "Interview practice",
    ]) {
      expect(row(name).free).toBe(false);
      expect(row(name).pro).toBe(true);
    }
    expect(PLAN_LIMITS.free.tailor).toBe(0);
    expect(PLAN_LIMITS.free.coverLetters).toBe(0);
    expect(PLAN_LIMITS.free.interviewSets).toBe(0);
    expect(row("Suggested jobs each day").free).toBe(
      `${PLAN_LIMITS.free.suggestedPerDay} a day`,
    );
    expect(PLAN_LIMITS.pro.suggestedPerDay).toBe(Infinity);
    expect(row("Suggested jobs each day").pro).toBe("No limit");
    expect(row("Job tracker").free).toBe(
      `Up to ${PLAN_LIMITS.free.trackedJobs} jobs`,
    );
    expect(PLAN_LIMITS.pro.trackedJobs).toBe(Infinity);
    expect(row("Job tracker").pro).toBe("Unlimited");
    expect(row("Job alerts by email").free).toBe(
      `Up to ${PLAN_LIMITS.free.jobAlerts} alerts`,
    );
    expect(PLAN_LIMITS.pro.jobAlerts).toBe(Infinity);
    expect(row("Job alerts by email").pro).toBe("Unlimited");
  });

  it("the resume rows match what the builder enforces", () => {
    const row = (name: string) => COMPARE_ROWS.find((r) => r.feature === name)!;
    expect(row("Resumes").free).toBe(`${PLAN_LIMITS.free.maxResumes} resume`);
    expect(PLAN_LIMITS.pro.maxResumes).toBe(Infinity);
    expect(row("Resumes").pro).toBe("Unlimited");
    expect(row("Templates").free).toBe(`${FREE_TEMPLATE_IDS.length} templates`);
    expect(TEMPLATE_IDS.length).toBeGreaterThan(FREE_TEMPLATE_IDS.length);
    expect(PLAN_LIMITS.free.cleanPdfDownloads).toBe(Infinity);
    expect(row("PDF download")).toMatchObject({ free: true, pro: true });
    expect(row("Word (.docx) download")).toMatchObject({
      free: PLAN_LIMITS.free.docxExport,
      pro: PLAN_LIMITS.pro.docxExport,
    });
    expect(PLAN_LIMITS.free.docxExport).toBe(false);
    expect(PLAN_LIMITS.pro.docxExport).toBe(true);
  });

  beforeEach(() => {
    state.session = null;
    state.user = null;
  });

  async function page() {
    return renderToStaticMarkup(await ComparePlansPage());
  }

  it("renders the table with row headers, one h1, and both buttons for someone without Premium", async () => {
    const h = await page();
    expect(h).toContain("Free and Premium");
    expect(h).toContain("Basic job search is free. AI help is Premium.");
    expect(h.match(/<h1[ >]/g)).toHaveLength(1);
    expect(h.match(/<th scope="row"/g)).toHaveLength(COMPARE_ROWS.length);
    expect(h).toContain("Not included");
    expect(h).toContain('href="/pricing#plans"');
    expect(h).toContain(">Upgrade to Premium<");
    expect(h).toContain('href="/pricing"');
    expect(h).toContain(">Back to Premium<");
    expect(h).not.toMatch(/fit label/i);
  });

  it("shows the public header to a visitor and the member header to a member", async () => {
    expect(await page()).not.toContain('id="member-search"');
    state.session = { user: { id: "u1", email: "p@example.com" } };
    state.user = { id: "u1", plan: "free" };
    expect(await page()).toContain('id="member-search"');
  });

  it("does not ask a Premium member to upgrade", async () => {
    state.session = { user: { id: "u1", email: "p@example.com" } };
    state.user = { id: "u1", plan: "pro" };
    const h = await page();
    expect(h).not.toContain("Upgrade to Premium");
    expect(h).toContain(">Back to Premium<");
  });

  it("is listed in the sitemap", async () => {
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls.some((u) => u.endsWith("/pricing/compare"))).toBe(true);
  });
});
