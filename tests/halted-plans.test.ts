import { describe, it, expect, afterAll, vi, beforeEach } from "vitest";
import { randomUUID } from "node:crypto";

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
const razorpay = vi.hoisted(() => ({
  now: vi.fn<(id: string) => Promise<unknown>>(async () => ({})),
  atEnd: vi.fn<(id: string) => Promise<unknown>>(async () => ({})),
  fetch: vi.fn<(id: string) => Promise<{ status: string }>>(async () => ({ status: "halted" })),
}));
vi.mock("@/lib/razorpay", async (orig) => ({
  ...(await orig<typeof import("@/lib/razorpay")>()),
  cancelSubscriptionNow: razorpay.now,
  cancelSubscriptionAtCycleEnd: razorpay.atEnd,
  fetchSubscription: razorpay.fetch,
}));
let signedIn: string | null = null;
vi.mock("@/lib/auth", () => ({ auth: async () => (signedIn ? { user: { id: signedIn, email: "x@example.com" } } : null) }));

import pool, { createUser, createProSubscription, setSubscriptionStatus, getProSubscription } from "@/lib/db";
import { cancelHaltedPlans } from "@/lib/halted-plans";
import { POST as cancelRoute } from "@/app/api/billing/subscription/cancel/route";

const made: { users: string[]; subs: string[] } = { users: [], subs: [] };
async function member(status: string) {
  const id = randomUUID();
  await createUser({ id, email: `hp-${id}@example.com`, passwordHash: "x", emailVerified: true });
  made.users.push(id);
  const subId = `sub_${randomUUID()}`;
  made.subs.push(subId);
  await createProSubscription({ id: subId, userId: id, plan: "monthly", razorpayPlanId: "plan_x", amount: 146000, currency: "INR" });
  await setSubscriptionStatus(subId, status);
  return { id, subId };
}

beforeEach(() => {
  for (const f of [razorpay.now, razorpay.atEnd, razorpay.fetch]) f.mockReset();
  razorpay.now.mockResolvedValue({});
  razorpay.atEnd.mockResolvedValue({});
  razorpay.fetch.mockResolvedValue({ status: "halted" });
  signedIn = null;
});
afterAll(async () => {
  if (made.subs.length) await pool.query("DELETE FROM pro_subscriptions WHERE id = ANY($1)", [made.subs]);
  if (made.users.length) await pool.query("DELETE FROM users WHERE id = ANY($1)", [made.users]);
  await pool.end();
});

describe("cancelHaltedPlans (before a new plan or a pass)", () => {
  it("cancels a halted plan at Razorpay and marks it cancelled", async () => {
    const m = await member("halted");
    expect(await cancelHaltedPlans(m.id)).toEqual({ ok: true });
    expect(razorpay.now).toHaveBeenCalledExactlyOnceWith(m.subId);
    expect((await getProSubscription(m.subId))?.status).toBe("cancelled");
  });

  it("does nothing for a member with no halted plan", async () => {
    const m = await member("active");
    expect(await cancelHaltedPlans(m.id)).toEqual({ ok: true });
    expect(razorpay.now).not.toHaveBeenCalled();
    expect((await getProSubscription(m.subId))?.status).toBe("active");
  });

  it("stops the caller when Razorpay refuses and the plan is not already stopped", async () => {
    const m = await member("halted");
    razorpay.now.mockRejectedValue(new Error("boom"));
    expect((await cancelHaltedPlans(m.id)).ok).toBe(false);
    expect((await getProSubscription(m.subId))?.status).toBe("halted");
  });

  it("carries on when Razorpay refuses because the plan was already cancelled there", async () => {
    const m = await member("halted");
    razorpay.now.mockRejectedValue(new Error("already cancelled"));
    razorpay.fetch.mockResolvedValue({ status: "cancelled" });
    expect(await cancelHaltedPlans(m.id)).toEqual({ ok: true });
    expect((await getProSubscription(m.subId))?.status).toBe("cancelled");
  });
});

describe("cancelling a plan from the dashboard", () => {
  it("an active plan stops at the end of its cycle", async () => {
    const m = await member("active");
    signedIn = m.id;
    expect((await cancelRoute()).status).toBe(200);
    expect(razorpay.atEnd).toHaveBeenCalledExactlyOnceWith(m.subId);
    expect(razorpay.now).not.toHaveBeenCalled();
    expect((await getProSubscription(m.subId))?.cancel_at_cycle_end).toBe(true);
  });

  it("a pending plan (a renewal failed, Razorpay is retrying) is cancelled now, so a retry cannot charge afterwards", async () => {
    const m = await member("pending");
    signedIn = m.id;
    expect((await cancelRoute()).status).toBe(200);
    expect(razorpay.now).toHaveBeenCalledExactlyOnceWith(m.subId);
    expect(razorpay.atEnd).not.toHaveBeenCalled();
    expect((await getProSubscription(m.subId))?.status).toBe("cancelled");
  });
});
