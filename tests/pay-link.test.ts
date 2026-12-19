import { describe, it, expect, afterAll, vi, beforeEach } from "vitest";
import { randomUUID } from "node:crypto";

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
const razorpay = vi.hoisted(() => ({ fetch: vi.fn<(id: string) => Promise<Record<string, unknown>>>() }));
vi.mock("@/lib/razorpay", async (orig) => ({ ...(await orig<typeof import("@/lib/razorpay")>()), fetchSubscription: razorpay.fetch }));
let signedIn: string | null = null;
vi.mock("@/lib/auth", () => ({ auth: async () => (signedIn ? { user: { id: signedIn, email: "x@example.com" } } : null) }));

import pool, { createUser, createProSubscription, setSubscriptionStatus } from "@/lib/db";
import { POST, isRazorpayPayUrl } from "@/app/api/billing/subscription/pay-link/route";

const made: { users: string[]; subs: string[] } = { users: [], subs: [] };
async function member(status: string) {
  const id = randomUUID();
  await createUser({ id, email: `pl-${id}@example.com`, passwordHash: "x", emailVerified: true });
  made.users.push(id);
  const subId = `sub_${randomUUID()}`;
  made.subs.push(subId);
  await createProSubscription({ id: subId, userId: id, plan: "monthly", razorpayPlanId: "plan_x", amount: 146000, currency: "INR" });
  await setSubscriptionStatus(subId, status);
  return { id, subId };
}
beforeEach(() => {
  razorpay.fetch.mockReset();
  signedIn = null;
});
afterAll(async () => {
  if (made.subs.length) await pool.query("DELETE FROM pro_subscriptions WHERE id = ANY($1)", [made.subs]);
  if (made.users.length) await pool.query("DELETE FROM users WHERE id = ANY($1)", [made.users]);
  await pool.end();
});

describe("isRazorpayPayUrl", () => {
  it.each(["https://rzp.io/i/abc", "https://razorpay.com/x", "https://api.razorpay.com/x"])("accepts %s", (u) => expect(isRazorpayPayUrl(u)).toBe(true));
  it.each(["http://rzp.io/i/abc", "https://evilrzp.io/i", "https://rzp.io.evil.com/i", "https://razorpay.com.evil.com/", "javascript:alert(1)", "not a url", null, undefined])(
    "refuses %s",
    (u) => expect(isRazorpayPayUrl(u)).toBe(false)
  );
});

describe("Pay now", () => {
  it("signed out: 401", async () => {
    expect((await POST()).status).toBe(401);
  });

  it("a pending plan gets Razorpay's payment page", async () => {
    const m = await member("pending");
    signedIn = m.id;
    razorpay.fetch.mockResolvedValue({ status: "pending", short_url: "https://rzp.io/i/pay123" });
    const res = await POST();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, url: "https://rzp.io/i/pay123" });
    expect(razorpay.fetch).toHaveBeenCalledExactlyOnceWith(m.subId);
  });

  it("an active plan has nothing waiting: 404, and Razorpay is not called", async () => {
    const m = await member("active");
    signedIn = m.id;
    expect((await POST()).status).toBe(404);
    expect(razorpay.fetch).not.toHaveBeenCalled();
  });

  it("someone else's pending plan is never used", async () => {
    await member("pending");
    const other = await member("active");
    signedIn = other.id;
    expect((await POST()).status).toBe(404);
  });

  it("Razorpay already collected it: says so, with no link", async () => {
    const m = await member("pending");
    signedIn = m.id;
    razorpay.fetch.mockResolvedValue({ status: "active", short_url: "https://rzp.io/i/pay123" });
    expect(await (await POST()).json()).toEqual({ ok: true, alreadyPaid: true });
  });

  it("a plan Razorpay has halted is not paid from here: 409 and no link (a new card would reactivate it without collecting)", async () => {
    const m = await member("pending");
    signedIn = m.id;
    razorpay.fetch.mockResolvedValue({ status: "halted", short_url: "https://rzp.io/i/pay123" });
    const res = await POST();
    expect(res.status).toBe(409);
    expect(JSON.stringify(await res.json())).not.toContain("rzp.io");
  });

  it("no payment page from Razorpay: 502", async () => {
    const m = await member("pending");
    signedIn = m.id;
    razorpay.fetch.mockResolvedValue({ status: "pending", short_url: null });
    expect((await POST()).status).toBe(502);
  });

  it("a plan Lettr already has as halted shows no payment: 404", async () => {
    const m = await member("halted");
    signedIn = m.id;
    expect((await POST()).status).toBe(404);
    expect(razorpay.fetch).not.toHaveBeenCalled();
  });

  it("Razorpay says the plan is cancelled: 409", async () => {
    const m = await member("pending");
    signedIn = m.id;
    razorpay.fetch.mockResolvedValue({ status: "cancelled", short_url: "https://rzp.io/i/pay123" });
    expect((await POST()).status).toBe(409);
  });

  it("a link that is not Razorpay's is never returned: 502", async () => {
    const m = await member("pending");
    signedIn = m.id;
    razorpay.fetch.mockResolvedValue({ status: "pending", short_url: "https://evil.example.com/pay" });
    expect((await POST()).status).toBe(502);
  });

  it("Razorpay down: 502", async () => {
    const m = await member("pending");
    signedIn = m.id;
    razorpay.fetch.mockRejectedValue(new Error("boom"));
    expect((await POST()).status).toBe(502);
  });
});
