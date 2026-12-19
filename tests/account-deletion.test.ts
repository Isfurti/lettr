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
const razorpay = vi.hoisted(() => ({
  cancel: vi.fn<(id: string) => Promise<unknown>>(async () => ({})),
  fetch: vi.fn<(id: string) => Promise<{ status: string }>>(async () => ({ status: "active" })),
}));
vi.mock("@/lib/razorpay", async (orig) => ({
  ...(await orig<typeof import("@/lib/razorpay")>()),
  cancelSubscriptionNow: razorpay.cancel,
  fetchSubscription: razorpay.fetch,
}));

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
  razorpay.fetch.mockReset();
  razorpay.fetch.mockResolvedValue({ status: "active" });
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
    expect(r.status).toBe("choice_needed");
    expect(await userExists(id)).toBe(true);
    expect(razorpay.cancel).not.toHaveBeenCalled();
  });

  it("yes: cancels at Razorpay first, then deletes the account", async () => {
    const { id, subId } = await member();
    const r = await deleteAccountAskingAboutSubscription(id, true);
    expect(r).toEqual({ status: "deleted", subscription: "ended" });
    expect(razorpay.cancel).toHaveBeenCalledExactlyOnceWith(subId);
    expect(await userExists(id)).toBe(false);
    expect((await getProSubscription(subId!))?.status).toBe("cancelled");
  });

  it("yes, but Razorpay already stopped that plan: carries on and deletes", async () => {
    const { id } = await member();
    razorpay.cancel.mockRejectedValueOnce(new Error("already cancelled"));
    razorpay.fetch.mockResolvedValueOnce({ status: "cancelled" });
    expect(await deleteAccountAskingAboutSubscription(id, true)).toEqual({ status: "deleted", subscription: "ended" });
    expect(await userExists(id)).toBe(false);
  });

  it("yes, but Razorpay refuses and the plan is still running (or can't be checked): the account stays", async () => {
    const a = await member();
    razorpay.cancel.mockRejectedValueOnce(new Error("down"));
    razorpay.fetch.mockResolvedValueOnce({ status: "active" });
    expect((await deleteAccountAskingAboutSubscription(a.id, true)).status).toBe("cancel_failed");
    expect(await userExists(a.id)).toBe(true);
    expect((await getProSubscription(a.subId!))?.status).toBe("active");

    const b = await member();
    razorpay.cancel.mockRejectedValueOnce(new Error("down"));
    razorpay.fetch.mockRejectedValueOnce(new Error("down too"));
    expect((await deleteAccountAskingAboutSubscription(b.id, true)).status).toBe("cancel_failed");
    expect(await userExists(b.id)).toBe(true);
  });

  it("a plan whose renewal failed (pending, Razorpay is retrying) still counts as charging: asks, and yes cancels it", async () => {
    const { id, subId } = await member({ status: "pending" });
    const ask = await deleteAccountAskingAboutSubscription(id, undefined);
    expect(ask.status === "choice_needed" && ask.subscriptionIds).toEqual([subId]);
    expect(await deleteAccountAskingAboutSubscription(id, true)).toEqual({ status: "deleted", subscription: "ended" });
    expect(razorpay.cancel).toHaveBeenCalledExactlyOnceWith(subId);
  });

  it("a halted plan has stopped charging, so nothing is asked, but it is cancelled: the card-change link Razorpay emails could switch it back on", async () => {
    const { id, subId } = await member({ status: "halted" });
    expect(await deleteAccountAskingAboutSubscription(id, undefined)).toEqual({ status: "deleted", subscription: "none" });
    expect(razorpay.cancel).toHaveBeenCalledExactlyOnceWith(subId);
  });

  it("a halted plan whose cancel fails stops the deletion: it could be switched back on for an account that is gone", async () => {
    const { id } = await member({ status: "halted" });
    razorpay.cancel.mockRejectedValue(new Error("5xx"));
    razorpay.fetch.mockResolvedValue({ status: "halted" });
    expect((await deleteAccountAskingAboutSubscription(id, undefined)).status).toBe("cancel_failed");
    expect(await userExists(id)).toBe(true);
  });

  it("a halted plan Razorpay has already stopped does not stop the deletion", async () => {
    const { id } = await member({ status: "halted" });
    razorpay.cancel.mockRejectedValue(new Error("already cancelled"));
    razorpay.fetch.mockResolvedValue({ status: "cancelled" });
    expect(await deleteAccountAskingAboutSubscription(id, undefined)).toEqual({ status: "deleted", subscription: "none" });
  });

  it("two plans that still charge: asks once naming both, and yes cancels both", async () => {
    const { id, subId } = await member();
    const second = `sub_${randomUUID()}`;
    made.subs.push(second);
    await createProSubscription({ id: second, userId: id, plan: "quarter", razorpayPlanId: "plan_y", amount: 349000, currency: "INR" });
    await setSubscriptionStatus(second, "active");
    const ask = await deleteAccountAskingAboutSubscription(id, undefined);
    expect(ask.status === "choice_needed" && ask.subscriptionIds.sort()).toEqual([subId, second].sort());
    expect(await deleteAccountAskingAboutSubscription(id, true)).toEqual({ status: "deleted", subscription: "ended" });
    expect(razorpay.cancel).toHaveBeenCalledTimes(2);
  });

  it("a checkout started but never paid is cancelled too, even on no, and a failure there never blocks deletion", async () => {
    const { id, subId } = await member({ status: "created" });
    razorpay.cancel.mockRejectedValueOnce(new Error("can't cancel an unpaid plan"));
    expect(await deleteAccountAskingAboutSubscription(id, undefined)).toEqual({ status: "deleted", subscription: "none" });
    expect(razorpay.cancel).toHaveBeenCalledExactlyOnceWith(subId);
    expect(await userExists(id)).toBe(false);
    expect((await getProSubscription(subId!))?.status).toBe("cancelled");
  });

  it("yes, but Razorpay refuses (old check): the account stays, so no charge is left running for a deleted account", async () => {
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

  it.each(["cancelled", "completed"])("a %s plan: deletes without asking", async (status) => {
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
    const body = await res.json();
    expect(body.needsChoice).toBe(true);
    expect(body.subscriptionIds).toHaveLength(1);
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
    expect(await userExists(a.id)).toBe(false);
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
