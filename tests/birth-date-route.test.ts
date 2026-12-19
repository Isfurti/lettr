import { describe, it, expect, afterAll, beforeEach, vi } from "vitest";
import { randomUUID } from "node:crypto";
import pool, { createUser, getBirthDate, userExists } from "@/lib/db";

let signedIn: string | null = null;
vi.mock("@/lib/auth", () => ({ auth: async () => (signedIn ? { user: { id: signedIn } } : null) }));

const made: string[] = [];
async function member() {
  const id = randomUUID();
  made.push(id);
  await createUser({ id, email: `dob-${id}@example.com`, passwordHash: "x", countryCode: "IN", pricingTier: "value" });
  signedIn = id;
  return id;
}
afterAll(async () => {
  await pool.query("DELETE FROM users WHERE id = ANY($1)", [made]);
  await pool.end();
});
beforeEach(() => {
  signedIn = null;
});

const post = async (birthDate: unknown) => {
  const { POST } = await import("@/app/api/account/birth-date/route");
  return POST(new Request("http://x/api/account/birth-date", { method: "POST", body: JSON.stringify({ birthDate }) }));
};
const get = async () => (await import("@/app/api/account/birth-date/route")).GET();
const isoYearsAgo = (years: number, extraDays = 0) => {
  const d = new Date(Date.now() + 5.5 * 3600_000);
  d.setUTCFullYear(d.getUTCFullYear() - years);
  d.setUTCDate(d.getUTCDate() + extraDays);
  return d.toISOString().slice(0, 10);
};

describe("/api/account/birth-date", () => {
  it("needs a signed-in member", async () => {
    expect((await get()).status).toBe(401);
    expect((await post("2000-01-01")).status).toBe(401);
  });

  it("asks a member with no date, saves it once, then stops asking", async () => {
    const id = await member();
    expect(await (await get()).json()).toEqual({ needed: true });
    const res = await post("2000-05-17");
    expect(await res.json()).toEqual({ ok: true, deleted: false, band: "adult" });
    expect(await getBirthDate(id)).toBe("2000-05-17");
    expect(await (await get()).json()).toEqual({ needed: false });
  });

  it("will not change a date already saved", async () => {
    const id = await member();
    await post("2000-05-17");
    const again = await post("1990-01-01");
    expect(again.status).toBe(409);
    expect(await getBirthDate(id)).toBe("2000-05-17");
  });

  it("rejects a date that is not real, and saves nothing", async () => {
    const id = await member();
    for (const bad of ["", "tomorrow", "2000-02-30", "2999-01-01", 5]) expect((await post(bad)).status).toBe(400);
    expect(await getBirthDate(id)).toBeNull();
    expect(await userExists(id)).toBe(true);
  });

  it("deletes the account at once for someone a day short of 16, and keeps no date", async () => {
    const id = await member();
    const res = await post(isoYearsAgo(16, 1));
    expect(await res.json()).toEqual({ ok: true, deleted: true });
    expect(await userExists(id)).toBe(false);
    expect(await getBirthDate(id)).toBeUndefined();
  });

  it("keeps the account of someone who turns 16 today, and of a 17 year old", async () => {
    const a = await member();
    expect(await (await post(isoYearsAgo(16))).json()).toEqual({ ok: true, deleted: false, band: "16to17" });
    expect(await userExists(a)).toBe(true);
    const b = await member();
    expect(await (await post(isoYearsAgo(17, 1))).json()).toMatchObject({ deleted: false, band: "16to17" });
    expect(await userExists(b)).toBe(true);
  });

  it("deletes the member's own data with the account", async () => {
    const id = await member();
    await pool.query("INSERT INTO job_applications (id, user_id, company) VALUES ($1, $2, 'Acme')", [randomUUID(), id]);
    await post(isoYearsAgo(12));
    expect((await pool.query("SELECT 1 FROM job_applications WHERE user_id = $1", [id])).rowCount).toBe(0);
  });

  it("limits how often it can be tried", async () => {
    await member();
    let last = 200;
    for (let i = 0; i < 12; i++) last = (await post("2999-01-01")).status;
    expect(last).toBe(429);
  });
});
