import { describe, it, expect } from "vitest";
import { createHmac } from "node:crypto";
import { REGION_PRICES } from "@/lib/plans";
import {
  autoRenewProUntil,
  razorpayPeriod,
  RENEWAL_PERIOD,
  renewingAmountMinor,
  renewingDescription,
  renewingPlanKey,
} from "@/lib/pro-pass";
import { subscriptionsEnabled, verifySubscriptionSignature } from "@/lib/razorpay";
import { formatMinor } from "@/lib/pro-payments";

describe("renewing Pro plans", () => {
  it("renew at the same prices as the plans, in every region including India", () => {
    for (const k of Object.keys(REGION_PRICES)) {
      const p = REGION_PRICES[k];
      expect(renewingAmountMinor(p, "monthly"), k).toBe(Math.round(p.monthly * 100));
      expect(renewingAmountMinor(p, "quarter"), k).toBe(Math.round(p.quarter * 100));
    }
    expect(renewingAmountMinor(REGION_PRICES.IN, "monthly")).toBe(146000);
    expect(renewingAmountMinor(REGION_PRICES.US, "monthly")).toBe(2560);
    expect(renewingAmountMinor(REGION_PRICES.US, "quarter")).toBe(6490);
  });

  it("map to the right Razorpay periods", () => {
    expect(razorpayPeriod("monthly")).toEqual({ period: "monthly", interval: 1 });
    expect(razorpayPeriod("quarter")).toEqual({ period: "monthly", interval: 3 });
    expect(razorpayPeriod("yearly")).toEqual({ period: "yearly", interval: 1 });
    expect(RENEWAL_PERIOD.quarter).toBe("every 3 months");
    expect(renewingDescription("yearly")).toBe("Lettr Premium - yearly, renews automatically");
  });

  it("stay off until switched on", () => {
    expect(subscriptionsEnabled({})).toBe(false);
    expect(subscriptionsEnabled({ RAZORPAY_SUBSCRIPTIONS: "on" })).toBe(true);
    expect(subscriptionsEnabled({ RAZORPAY_SUBSCRIPTIONS: "off" })).toBe(false);
  });

  it("end Premium on the last day of the paid period in India time, with no grace days", () => {
    const end = Date.UTC(2027, 0, 15, 5, 0) / 1000; // 15 Jan, 10:30 in India
    expect(autoRenewProUntil(end).toISOString()).toBe("2027-01-15T18:29:59.999Z"); // 23:59:59.999 in India
    const now = new Date(Date.UTC(2027, 0, 10));
    expect(autoRenewProUntil(null, 3, now).getUTCMonth()).toBe(3); // about 3 months later
  });

  it("check the checkout signature", () => {
    const secret = "test_secret";
    const signature = createHmac("sha256", secret).update("pay_1|sub_1").digest("hex");
    expect(verifySubscriptionSignature({ subscriptionId: "sub_1", paymentId: "pay_1", signature, secret })).toBe(true);
    expect(verifySubscriptionSignature({ subscriptionId: "sub_2", paymentId: "pay_1", signature, secret })).toBe(false);
    expect(verifySubscriptionSignature({ subscriptionId: "sub_1", paymentId: "pay_1", signature: "", secret })).toBe(false);
  });

  it("name plans and format amounts", () => {
    expect(renewingPlanKey("quarter", "usd", 4900)).toBe("quarter_USD_4900");
    expect(formatMinor(2400, "USD")).toBe("$24");
    expect(formatMinor(59900, "INR")).toBe("₹599");
  });
});
