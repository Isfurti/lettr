import { describe, it, expect } from "vitest";
import { stockPhrase, pickVaried } from "@/lib/stock-phrases";
import { guardRewrites, HONESTY_RULES, retryReminder } from "@/lib/ai-honesty";

describe("stockPhrase", () => {
  it("finds common machine-sounding phrases", () => {
    expect(stockPhrase("Spearheaded the new onboarding flow", "ran onboarding")).toBe("Spearheaded");
    expect(stockPhrase("Results-driven analyst with a proven track record", "analyst")).toBeTruthy();
    expect(stockPhrase("Leveraged Excel to track orders", "tracked orders in Excel")).toBe("Leveraged");
    expect(stockPhrase("Passionate about customer care", "customer care")).toBeTruthy();
  });
  it("leaves plain wording alone", () => {
    expect(stockPhrase("Led a team of 4 support agents", "led 4 agents")).toBeNull();
    expect(stockPhrase("Cut report time from 3 days to 4 hours", "report time")).toBeNull();
    expect(stockPhrase("Handled dynamic programming problems for the team", "dynamic programming")).toBeNull();
  });
  it("allows a phrase the person wrote themselves", () => {
    expect(stockPhrase("Structured a leveraged buyout model", "built a leveraged buyout model")).toBeNull();
    expect(stockPhrase("Set up dynamic pricing rules", "dynamic pricing")).toBeNull();
  });
});

describe("pickVaried", () => {
  it("prefers different opening words", () => {
    const out = pickVaried(["Led a team of 4", "Led the rota", "Built a tracker", "Cut costs"], 3);
    expect(out).toEqual(["Led a team of 4", "Built a tracker", "Cut costs"]);
  });
  it("fills with repeats rather than returning fewer", () => {
    const out = pickVaried(["Led A", "Led B", "Led C"], 3);
    expect(out).toHaveLength(3);
  });
  it("keeps the original order and never exceeds max", () => {
    const out = pickVaried(["Built A", "Led B", "Built C", "Cut D", "Sold E"], 3);
    expect(out).toEqual(["Built A", "Led B", "Cut D"]);
  });
  it("handles empty input", () => {
    expect(pickVaried([])).toEqual([]);
  });
});

describe("guardRewrites with stock phrases", () => {
  it("drops an option with a stock phrase and keeps the plain one", () => {
    const r = guardRewrites("answered customer calls", [
      "Spearheaded customer call handling",
      "Answered customer calls and logged each one",
    ]);
    expect(r.kept).toEqual(["Answered customer calls and logged each one"]);
    expect(r.dropped).toHaveLength(1);
  });
  it("honesty rules and retry reminder still ask for facts only", () => {
    expect(HONESTY_RULES).toMatch(/Never guess a figure/);
    expect(HONESTY_RULES).toMatch(/different words/);
    expect(retryReminder(["x"])).toMatch(/stock resume phrases/);
  });
});
