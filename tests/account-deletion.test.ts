import { describe, it, expect, afterAll, vi, beforeEach } from "vitest";
import { randomUUID } from "node:crypto";
import pool, {
  createUser,
  userExists,
  createProSubscription,
  setSubscriptionStatus,
  markSubscriptionCancelling,
  getProSubscription,
  recordSubscriptionCharge,
} from "@/lib/db";
import { deleteAccountAskingAboutSubscription } from "@/lib/account-deletion";

// Razorpay is replaced: the real cancel needs live keys (checked on staging in Razorpay test mode).
const razorpay = vi.hoisted(() => ({ cancel: vi.fn<(id: string) => Promise<unknown>>(async () => ({})) }));
vi.mock("@/lib/razorpay", async (orig) => ({ ...(await orig<typeof import("@/lib/razorpay")>()), cancelSubscriptionAtCycleEnd: razorpay.cancel }));

let signedIn: string | null = null;
vi.mock("@/lib/auth", () => ({ auth: async () => (signedIn ? { user: { id: signedIn, email: "x@example.com" } } : null) }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

const made: { users: string[]; subs: string[] } = { users: [], subs: [] };

async function member(opts: { status?: string; cancelling?: boolean; subscribed?: boolean } = {}) {
  const id = randomUUID();
  await createUser({ id, email: `del-${id}@example.com`, passwordHash: "x", emailVerified: true });
  made.users.push(id);
  let subId: string | null = null;
  if (opts.subscribed !== false) {
    subId = `sub_${randomUUID()}`;
    made.subs.push(subId);
    await createProSubscription({ id: subId, userId: id, plan: "monthly", razorpayPlanId: "plan_x", amount: 146000, currency: "INR" });
    await setSubscriptionStatus(subId, opts.status ?? "active");
    if (opts.cancelling) await markSubscriptionCancelling(subId);
  }
  return { id, subId };
}

beforeEach(() => {
  razorpay.cancel.mockReset();
  razorpay.cancel.mockResolvedValue({});
  signedIn = null;
});

afterAll(async () => {
  await pool.query("DELETE FROM payments WHERE order_id LIKE 'sub_pay_del_%'");
  if (made.subs.length) await pool.query("DELETE FROM pro_subscriptions WHERE id = ANY($1)", [made.subs]);
  if (made.users.length) await pool.query("DELETE FROM users WHERE id = ANY($1)", [made.users]);
  await pool.end();
});

describe("deleting an account with a Premium plan that still renews", () => {
  it("asks first, and deletes nothing until the member answers", async () => {
    const { id } = await member();
    const r = await deleteAccountAskingAboutSubscription(id, undefined);
    expect(r).toEqual({ status: "choice_needed" });
    expect(await userExists(id)).toBe(true);
    expect(razorpay.cancel).not.toHaveBeenCalled();
  });

  it("yes: cancels at Razorpay first, then deletes the account", async () => {
    const { id, subId } = await member();
    const r = await deleteAccountAskingAboutSubscription(id, true);
    expect(r).toEqual({ status: "deleted", subscription: "ended" });
    expect(razorpay.cancel).toHaveBeenCalledExactlyOnceWith(subId);
    expect(await userExists(id)).toBe(false);
  });

  it("yes, but Razorpay refuses: the account stays, so no charge is left running for a deleted account", async () => {
    const { id } = await member();
    razorpay.cancel.mockRejectedValueOnce(new Error("Razorpay couldn't cancel the subscription: down"));
    const r = await deleteAccountAskingAboutSubscription(id, true);
    expect(r.status).toBe("cancel_failed");
    expect(await userExists(id)).toBe(true);
  });

  it("no: deletes the account and leaves the subscription alone", async () => {
    const { id, subId } = await member();
    const r = await deleteAccountAskingAboutSubscription(id, false);
    expect(r).toEqual({ status: "deleted", subscription: "left_running" });
    expect(razorpay.cancel).not.toHaveBeenCalled();
    expect(await userExists(id)).toBe(false);
    // The row is kept (no member any more), still active, so later Razorpay events are still recognised.
    const row = await getProSubscription(subId!);
    expect(row?.user_id).toBeNull();
    expect(row?.status).toBe("active");
  });

  it("a charge that arrives after the member said no is recorded without a member and does not fail", async () => {
    const { id, subId } = await member();
    await deleteAccountAskingAboutSubscription(id, false);
    const r = await recordSubscriptionCharge({
      subscriptionId: subId!,
      paymentId: `pay_del_${randomUUID()}`,
      amount: 146000,
      currency: "INR",
      currentEnd: new Date("2099-01-01"),
      proUntil: new Date("2099-01-01"),
    });
    expect(r).not.toBeNull();
    expect(r?.user).toBeUndefined();
  });
});

describe("deleting an account that has nothing left to charge", () => {
  it("no subscription: deletes without asking", async () => {
    const { id } = await member({ subscribed: false });
    expect(await deleteAccountAskingAboutSubscription(id, undefined)).toEqual({ status: "deleted", subscription: "none" });
    expect(await userExists(id)).toBe(false);
    expect(razorpay.cancel).not.toHaveBeenCalled();
  });

  it("a plan already set to stop at its cycle end: deletes without asking", async () => {
    const { id } = await member({ cancelling: true });
    expect(await deleteAccountAskingAboutSubscription(id, undefined)).toEqual({ status: "deleted", subscription: "none" });
    expect(razorpay.cancel).not.toHaveBeenCalled();
  });

  it.each(["halted", "cancelled", "completed", "created"])("a %s plan: deletes without asking", async (status) => {
    const { id } = await member({ status });
    expect(await deleteAccountAskingAboutSubscription(id, undefined)).toEqual({ status: "deleted", subscription: "none" });
    expect(razorpay.cancel).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/account", () => {
  const call = async (body: unknown) => {
    const { DELETE } = await import("@/app/api/account/route");
    return DELETE(new Request("http://x/api/account", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
  };

  it("refuses when signed out, and without the typed word", async () => {
    expect((await call({ confirm: "DELETE" })).status).toBe(401);
    const { id } = await member();
    signedIn = id;
    expect((await call({ confirm: "delete" })).status).toBe(400);
    expect(await userExists(id)).toBe(true);
  });

  it("answers 409 with needsChoice for a renewing plan, and deletes nothing", async () => {
    const { id } = await member();
    signedIn = id;
    const res = await call({ confirm: "DELETE" });
    expect(res.status).toBe(409);
    expect((await res.json()).needsChoice).toBe(true);
    expect(await userExists(id)).toBe(true);
  });

  it("ignores an answer that is not a real yes or no", async () => {
    const { id } = await member();
    signedIn = id;
    const res = await call({ confirm: "DELETE", endSubscription: "yes" });
    expect(res.status).toBe(409);
    expect(await userExists(id)).toBe(true);
  });

  it("yes ends the plan and deletes; no deletes and says the plan is still running", async () => {
    const a = await member();
    signedIn = a.id;
    const yes = await call({ confirm: "DELETE", endSubscription: true });
    expect(yes.status).toBe(200);
    expect((await yes.json()).subscription).toBe("ended");
    expect(razorpay.cancel).toHaveBeenCalledExactlyOnceWith(a.subId);

    const b = await member();
    signedIn = b.id;
    const no = await call({ confirm: "DELETE", endSubscription: false });
    expect((await no.json()).subscription).toBe("left_running");
    expect(await userExists(b.id)).toBe(false);
  });

  it("answers 502 and keeps the account when Razorpay refuses", async () => {
    const { id } = await member();
    signedIn = id;
    razorpay.cancel.mockRejectedValueOnce(new Error("down"));
    const res = await call({ confirm: "DELETE", endSubscription: true });
    expect(res.status).toBe(502);
    expect(await userExists(id)).toBe(true);
  });

  it("a member with no plan is deleted in one call", async () => {
    const { id } = await member({ subscribed: false });
    signedIn = id;
    const res = await call({ confirm: "DELETE" });
    expect(res.status).toBe(200);
    expect((await res.json()).subscription).toBe("none");
  });
});
