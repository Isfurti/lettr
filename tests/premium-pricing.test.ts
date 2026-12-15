import { describe, it, expect } from "vitest";
import { getRegionPrices, perMonth, REGION_PRICES, savingsPercent, SELLABLE_PLANS, allRegionPriceRows } from "@/lib/plans";
import { isPlanId, isSellablePlan, passAmountMinor, PRO_PASSES } from "@/lib/pro-pass";

describe("Premium prices (15 December decisions)", () => {
  it("India: ₹1,460 a month and ₹3,490 for 3 months, GST included", () => {
    const p = REGION_PRICES.IN;
    expect([p.monthly, p.quarter]).toEqual([1460, 3490]);
    expect(p.format(p.monthly)).toBe("₹1,460");
    expect(p.format(p.quarter)).toBe("₹3,490");
    expect(p.taxNote).toMatch(/GST/);
  });

  it("US: $25.60 and $64.90, charged as 2560 and 6490 cents", () => {
    const p = REGION_PRICES.US;
    expect(p.format(p.monthly)).toBe("$25.60");
    expect(p.format(p.quarter)).toBe("$64.90");
    expect(passAmountMinor(p, "monthly")).toBe(2560);
    expect(passAmountMinor(p, "quarter")).toBe(6490);
  });

  it("every region carries the prices in the spec", () => {
    const want: Record<string, [number, number]> = {
      GB: [20.2, 51.6], EU: [22.9, 58.2], AU: [37.7, 94.9], MID: [12.1, 31.6], VALUE: [6.7, 16.6],
    };
    for (const [k, [m, q]] of Object.entries(want)) expect([REGION_PRICES[k].monthly, REGION_PRICES[k].quarter], k).toEqual([m, q]);
    expect(REGION_PRICES.EU.format(22.9)).toBe("€22.90");
    expect(REGION_PRICES.AU.format(94.9)).toBe("A$94.90");
    expect(REGION_PRICES.GB.format(20.2)).toBe("£20.20");
  });

  it("every charge is a whole number of paise or cents", () => {
    for (const [k, p] of Object.entries(REGION_PRICES)) {
      for (const plan of SELLABLE_PLANS) {
        const minor = passAmountMinor(p, plan);
        expect(Number.isInteger(minor), `${k} ${plan}`).toBe(true);
        expect(minor, `${k} ${plan}`).toBe(Math.round(p[plan] * 100));
      }
    }
  });

  it("has no yearly price anywhere", () => {
    for (const p of Object.values(REGION_PRICES)) expect("yearly" in p).toBe(false);
    expect(SELLABLE_PLANS).toEqual(["monthly", "quarter"]);
    expect(allRegionPriceRows().every((r) => !("yearly" in r.prices))).toBe(true);
  });

  it("refuses the yearly plan for a new purchase but still knows it for old members", () => {
    expect(isSellablePlan("yearly")).toBe(false);
    expect(isSellablePlan("monthly")).toBe(true);
    expect(isSellablePlan("quarter")).toBe(true);
    expect(isSellablePlan(undefined)).toBe(false);
    expect(isPlanId("yearly")).toBe(true);
    expect(PRO_PASSES.yearly.months).toBe(12);
  });

  it("shows savings and the per-month price of the 3-month plan without float noise", () => {
    expect(savingsPercent(REGION_PRICES.IN, "quarter")).toBe(20);
    expect(savingsPercent(REGION_PRICES.US, "quarter")).toBe(15);
    expect(savingsPercent(REGION_PRICES.IN, "monthly")).toBe(0);
    expect(perMonth(REGION_PRICES.IN, "quarter")).toBeCloseTo(1163.33, 2);
    expect(REGION_PRICES.IN.format(perMonth(REGION_PRICES.IN, "quarter"))).toBe("₹1,163");
    expect(REGION_PRICES.US.format(perMonth(REGION_PRICES.US, "quarter"))).toBe("$21.63");
    expect(REGION_PRICES.US.format(REGION_PRICES.US.monthly * 3)).toBe("$76.80");
  });

  it("picks India's prices for an Indian member", () => {
    expect(getRegionPrices("IN", "value")).toBe(REGION_PRICES.IN);
  });
});

describe("the word Premium", () => {
  it("replaces Pro in the words people see, while the stored plan value stays pro", async () => {
    const { PLAN_LIMITS } = await import("@/lib/limits");
    expect(Object.keys(PLAN_LIMITS)).toContain("pro");
    const { passDescription, renewingDescription } = await import("@/lib/pro-pass");
    expect(passDescription("quarter")).toBe("Lettr Premium - 3-month pass");
    expect(renewingDescription("monthly")).toBe("Lettr Premium - monthly, renews automatically");
  });
});
