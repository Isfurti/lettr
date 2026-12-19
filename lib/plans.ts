import { getTierForCountry, MID_TIER_COUNTRIES, VALUE_TIER_COUNTRIES, type PricingTier } from "./pricing-region";

/**
 * Premium plan prices shown on the pricing page, per price region.
 *
 * Display only for now: checkout is wired up just before launch, and until
 * then the plan buttons say "Opens at launch" so nobody is charged a price
 * that doesn't match this page. India prices include GST.
 */
/** Every plan that can be stored on a payment or subscription, including the yearly plan that is no longer sold. */
export type PlanId = "monthly" | "quarter" | "yearly";
/** The plans on sale: a monthly plan and a 3-month plan. There is no yearly plan. */
export type SellablePlanId = "monthly" | "quarter";
export const SELLABLE_PLANS: readonly SellablePlanId[] = ["monthly", "quarter"];

export type RegionPrices = {
  region: string;
  /** ISO currency code, so amounts in different currencies are never added together. */
  currency: "INR" | "USD" | "GBP" | "EUR" | "AUD";
  /** Formats an amount in the region's currency: "₹1,460", "$25.60" (two places when there are cents). */
  format: (amount: number) => string;
  monthly: number;
  quarter: number;
  taxNote?: string;
};

/** Rounds to whole cents, so sums like 25.6 * 3 don't show 76.80000000000001. */
export const toCents = (n: number) => Math.round(n * 100) / 100;

/** Rupees are always whole; other currencies show two places only when there are cents. */
const fmt = (symbol: string, locale = "en-US", whole = false) => (n: number) => {
  const v = toCents(n);
  const places = whole ? 0 : Number.isInteger(v) ? 0 : 2;
  return `${symbol}${v.toLocaleString(locale, { minimumFractionDigits: places, maximumFractionDigits: places })}`;
};

export const REGION_PRICES: Record<string, RegionPrices> = {
  IN: { region: "India", currency: "INR", format: fmt("₹", "en-IN", true), monthly: 1460, quarter: 3490, taxNote: "Prices include GST." },
  US: { region: "Standard", currency: "USD", format: fmt("$"), monthly: 25.6, quarter: 64.9 },
  GB: { region: "United Kingdom", currency: "GBP", format: fmt("£"), monthly: 20.2, quarter: 51.6 },
  EU: { region: "Europe", currency: "EUR", format: fmt("€"), monthly: 22.9, quarter: 58.2 },
  AU: { region: "Australia", currency: "AUD", format: fmt("A$"), monthly: 37.7, quarter: 94.9 },
  MID: { region: "Regional", currency: "USD", format: fmt("$"), monthly: 12.1, quarter: 31.6 },
  VALUE: { region: "Regional", currency: "USD", format: fmt("$"), monthly: 6.7, quarter: 16.6 },
};

export const EURO_COUNTRIES = new Set([
  "AT", "BE", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PT", "SI", "SK",
]);

/** Picks the price region for a country (saved tier wins over the country's default tier for USD regions). */
export function getRegionPrices(countryCode: string | null | undefined, savedTier?: string | null): RegionPrices {
  const code = countryCode?.toUpperCase() ?? "";
  if (code === "IN") return REGION_PRICES.IN;
  if (code === "GB") return REGION_PRICES.GB;
  if (code === "AU") return REGION_PRICES.AU;
  if (EURO_COUNTRIES.has(code)) return REGION_PRICES.EU;
  const tier: PricingTier =
    savedTier === "full" || savedTier === "mid" || savedTier === "value" ? savedTier : getTierForCountry(code);
  if (tier === "value") return REGION_PRICES.VALUE;
  if (tier === "mid") return REGION_PRICES.MID;
  return REGION_PRICES.US;
}

/**
 * The prices someone sees on the pricing page. Visitors who aren't signed in
 * see the prices of the country they browse from (US prices when unknown); once signed in, people see their own country's prices (their
 * saved country and tier, which is also what checkout charges).
 */
export function pricesForViewer(
  user: { country_code: string | null; pricing_tier: string | null } | null
): { prices: RegionPrices; tier: PricingTier } {
  if (!user || (!user.country_code && !user.pricing_tier)) return { prices: REGION_PRICES.US, tier: "full" };
  const saved = user.pricing_tier;
  const tier: PricingTier =
    saved === "full" || saved === "mid" || saved === "value" ? saved : getTierForCountry(user.country_code);
  return { prices: getRegionPrices(user.country_code, user.pricing_tier), tier };
}

/** Percentage saved versus paying monthly for the same number of months, rounded down. */
export function savingsPercent(prices: RegionPrices, plan: SellablePlanId): number {
  const months = plan === "quarter" ? 3 : 1;
  const total = Math.round((plan === "quarter" ? prices.quarter : prices.monthly) * 100);
  const full = Math.round(prices.monthly * 100) * months;
  return Math.max(0, Math.floor((1 - total / full) * 100));
}

/** What one month works out to on a plan, to whole cents (rupees are shown whole by the formatter). */
export function perMonth(prices: RegionPrices, plan: SellablePlanId): number {
  return plan === "quarter" ? toCents(prices.quarter / 3) : prices.monthly;
}

/**
 * The Premium price a saved user sees on the pricing page (monthly plan), e.g.
 * "₹1,460/mo". The admin pages use this so they always match what people are shown.
 */
export function monthlyPriceForUser(user: { country_code: string | null; pricing_tier: string | null }): {
  prices: RegionPrices;
  label: string;
} {
  const prices = getRegionPrices(user.country_code, user.pricing_tier);
  return { prices, label: `${prices.format(prices.monthly)}/mo` };
}

/**
 * Adds up monthly list prices per currency ("₹2,920 + $25.60"). A rough guide
 * only: it doesn't know who's on a 3-month or yearly plan.
 */
export function monthlyRevenueLabel(users: { country_code: string | null; pricing_tier: string | null }[]): string {
  const totals = new Map<RegionPrices["currency"], { amount: number; format: RegionPrices["format"] }>();
  for (const u of users) {
    const { prices } = monthlyPriceForUser(u);
    const cur = totals.get(prices.currency);
    totals.set(prices.currency, { amount: (cur?.amount ?? 0) + prices.monthly, format: prices.format });
  }
  if (totals.size === 0) return "₹0";
  return [...totals.values()].map((t) => t.format(t.amount)).join(" + ");
}

export type RegionPriceRow = {
  /** Key in REGION_PRICES. */
  id: string;
  name: string;
  /** Who gets these prices, in words. */
  appliesTo: string;
  prices: RegionPrices;
};

const countryNames = (codes: Iterable<string>) => {
  const names = new Intl.DisplayNames(["en"], { type: "region" });
  return [...codes].map((c) => names.of(c) ?? c).sort().join(", ");
};

/**
 * Every price region side by side, for the admin. The order is the one
 * getRegionPrices checks: named countries first, then the income tiers,
 * and the US prices for everyone else (also what signed-out visitors see).
 */
export function allRegionPriceRows(): RegionPriceRow[] {
  return [
    { id: "US", name: "Standard (USA)", appliesTo: "USA and every country not listed below. Also what signed-out visitors see.", prices: REGION_PRICES.US },
    { id: "IN", name: "India", appliesTo: "India", prices: REGION_PRICES.IN },
    { id: "GB", name: "United Kingdom", appliesTo: "United Kingdom", prices: REGION_PRICES.GB },
    { id: "EU", name: "Europe", appliesTo: countryNames(EURO_COUNTRIES), prices: REGION_PRICES.EU },
    { id: "AU", name: "Australia", appliesTo: "Australia", prices: REGION_PRICES.AU },
    { id: "MID", name: "Mid-income", appliesTo: countryNames(MID_TIER_COUNTRIES), prices: REGION_PRICES.MID },
    {
      id: "VALUE",
      name: "Lower-income",
      appliesTo: countryNames([...VALUE_TIER_COUNTRIES].filter((c) => c !== "IN")),
      prices: REGION_PRICES.VALUE,
    },
  ];
}
