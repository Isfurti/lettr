import { describe, it, expect } from "vitest";
import { ageBand, ageOn, checkBirthDate, parseIsoDate, todayInIndia } from "@/lib/age";

describe("age on a day", () => {
  it("turns 16 on the birthday, not a day before", () => {
    expect(ageOn("2010-12-15", "2026-12-14")).toBe(15);
    expect(ageOn("2010-12-15", "2026-12-15")).toBe(16);
    expect(ageOn("2010-12-15", "2026-12-16")).toBe(16);
  });
  it("turns 18 on the birthday, not a day before", () => {
    expect(ageOn("2008-12-15", "2026-12-14")).toBe(17);
    expect(ageOn("2008-12-15", "2026-12-15")).toBe(18);
  });
  it("counts a 29 February birthday from 1 March in years without one", () => {
    expect(ageOn("2008-02-29", "2024-02-28")).toBe(15);
    expect(ageOn("2008-02-29", "2024-02-29")).toBe(16);
    expect(ageOn("2008-02-29", "2026-02-28")).toBe(17);
    expect(ageOn("2008-02-29", "2026-03-01")).toBe(18);
  });
  it("handles the turn of the year", () => {
    expect(ageOn("2010-01-01", "2025-12-31")).toBe(15);
    expect(ageOn("2010-01-01", "2026-01-01")).toBe(16);
    expect(ageOn("2009-12-31", "2026-01-01")).toBe(16);
  });
  it("puts people in the right band", () => {
    expect([0, 15, 16, 17, 18, 40].map(ageBand)).toEqual(["under16", "under16", "16to17", "16to17", "adult", "adult"]);
  });
});

describe("today in India", () => {
  it("is the Indian date, 5 hours 30 minutes ahead of UTC", () => {
    expect(todayInIndia(new Date("2026-12-14T18:29:59Z"))).toBe("2026-12-14");
    expect(todayInIndia(new Date("2026-12-14T18:30:00Z"))).toBe("2026-12-15");
  });
});

describe("checking what was typed", () => {
  const now = new Date("2026-12-15T06:00:00Z"); // 11:30 in India, 15 December
  it("lets someone who turns 16 today in, and sends someone a day short away", () => {
    expect(checkBirthDate("2010-12-15", now)).toMatchObject({ ok: true, age: 16, band: "16to17" });
    expect(checkBirthDate("2010-12-16", now)).toMatchObject({ ok: true, age: 15, band: "under16" });
  });
  it("uses the Indian date at the edge of midnight", () => {
    const justAfter = new Date("2026-12-14T18:31:00Z"); // 00:01 on the 15th in India
    expect(checkBirthDate("2010-12-15", justAfter)).toMatchObject({ ok: true, age: 16 });
    const justBefore = new Date("2026-12-14T18:29:00Z"); // 23:59 on the 14th in India
    expect(checkBirthDate("2010-12-15", justBefore)).toMatchObject({ ok: true, age: 15 });
  });
  it("tells 17 from 18", () => {
    expect(checkBirthDate("2008-12-15", now)).toMatchObject({ ok: true, band: "adult" });
    expect(checkBirthDate("2008-12-16", now)).toMatchObject({ ok: true, band: "16to17" });
  });
  it("rejects things that are not a real past date", () => {
    for (const bad of ["", "15/12/2010", "2010-2-3", "2010-02-30", "2010-13-01", "2010-12-32", "2026-12-16", "2999-01-01", "1900-01-01", "1850-05-05", null, undefined, 20101215, {}, "2010-12-15T00:00:00Z", " 2010-12-15"]) {
      expect(checkBirthDate(bad, now).ok, String(bad)).toBe(false);
    }
  });
  it("reads only real calendar dates", () => {
    expect(parseIsoDate("2024-02-29")).toEqual({ y: 2024, m: 2, d: 29 });
    expect(parseIsoDate("2025-02-29")).toBeNull();
  });
});
