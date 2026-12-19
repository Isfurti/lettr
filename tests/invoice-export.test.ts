import { describe, it, expect, afterAll, beforeAll, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { unzipSync, strFromU8 } from "fflate";
import pool, { createUser, listAdminAuditLog } from "@/lib/db";
import { issueGstInvoice as issue, PLACEHOLDER_SELLER } from "@/lib/invoices";
import { buildInvoiceZip, fyPeriod, invoiceFileName, listInvoicesIn, monthPeriod, monthsIn, MAX_ZIP_INVOICES, registerCsv, summaryCsv } from "@/lib/invoice-export";

let signedIn: { id: string; email: string } | null = null;
vi.mock("@/lib/auth", () => ({ auth: async () => (signedIn ? { user: { id: signedIn.id, email: signedIn.email } } : null) }));

// Far in the future so no other test's invoices fall in these dates. FY 2090-91 = 1 Apr 2090 to 31 Mar 2091.
const T = (iso: string) => new Date(iso);
const FIRST = "2090-04-01T00:00:00+05:30";
const LAST_OF_FY = "2091-03-31T23:59:59+05:30";
const FIRST_OF_NEXT_FY = "2091-04-01T00:00:00+05:30";
const BEFORE_FY = "2090-03-31T23:59:59+05:30";

const issue1 = (userId: string, issuedAt: Date, over: Partial<Parameters<typeof issue>[0]> = {}) =>
  issue({ userId, buyerName: "Asha, \"Ace\" Rao", buyerEmail: `b-${randomUUID()}@example.com`, buyerCountry: "IN", buyerStateCode: "09", description: "Lettr Premium", currency: "INR", total: 146000, paymentRef: `pay-${randomUUID()}`, issuedAt, ...over }, PLACEHOLDER_SELLER);

const cleanup = () => pool.query("DELETE FROM invoices WHERE issued_at >= '2090-01-01' AND issued_at < '2095-01-01'");
let userId = "";
beforeAll(async () => {
  await createUser({ id: (userId = randomUUID()), email: `ie-${userId}@example.com`, passwordHash: "x", emailVerified: true });
  await cleanup();
});
afterAll(async () => {
  await cleanup();
  await pool.query("DELETE FROM users WHERE id = $1", [userId]);
  await pool.end();
});

const fakePdf = async (inv: { number: string }) => new TextEncoder().encode(`%PDF fake ${inv.number}`);

describe("periods", () => {
  it("a financial year runs 1 April to 31 March, India time", () => {
    const p = fyPeriod("2090-91")!;
    expect(p.from.toISOString()).toBe(T("2090-04-01T00:00:00+05:30").toISOString());
    expect(p.to.toISOString()).toBe(T("2091-04-01T00:00:00+05:30").toISOString());
    expect(fyPeriod("2090-92")).toBeNull();
    expect(fyPeriod("2099-00")).not.toBeNull();
    expect(fyPeriod("abc")).toBeNull();
  });
  it("a month is judged on the India calendar", () => {
    const p = monthPeriod("2090-10")!;
    expect(p.from.toISOString()).toBe(T("2090-10-01T00:00:00+05:30").toISOString());
    expect(p.to.toISOString()).toBe(T("2090-11-01T00:00:00+05:30").toISOString());
    expect(monthPeriod("2090-13")).toBeNull();
    expect(monthPeriod("2090-00")).toBeNull();
    expect(monthsIn(fyPeriod("2090-91")!)).toEqual(["2090-04","2090-05","2090-06","2090-07","2090-08","2090-09","2090-10","2090-11","2090-12","2091-01","2091-02","2091-03"]);
    expect(monthsIn(monthPeriod("2090-10")!)).toEqual(["2090-10"]);
  });
});

describe("what a period holds", () => {
  it("includes 23:59:59 on 31 March and 00:00 on 1 April, in the right year", async () => {
    const before = await issue1(userId, T(BEFORE_FY));
    const first = await issue1(userId, T(FIRST));
    const last = await issue1(userId, T(LAST_OF_FY));
    const next = await issue1(userId, T(FIRST_OF_NEXT_FY));
    const fy = (await listInvoicesIn(fyPeriod("2090-91")!)).map((r) => r.id);
    expect(fy).toEqual([first!.id, last!.id]);
    expect(fy).not.toContain(before!.id);
    expect(fy).not.toContain(next!.id);
    expect((await listInvoicesIn(fyPeriod("2089-90")!)).map((r) => r.id)).toContain(before!.id);
    expect((await listInvoicesIn(fyPeriod("2091-92")!)).map((r) => r.id)).toContain(next!.id);
    expect((await listInvoicesIn(monthPeriod("2091-03")!)).map((r) => r.id)).toEqual([last!.id]);
    expect((await listInvoicesIn(monthPeriod("2090-04")!)).map((r) => r.id)).toEqual([first!.id]);
    expect(before!.number).toContain("2089-90");
    expect(next!.number).toContain("2091-92");
  });
});

describe("the zip", () => {
  it("holds one PDF per invoice, the register and the summary, with the right totals", async () => {
    await cleanup();
    const a = await issue1(userId, T("2092-05-10T12:00:00+05:30"));
    const b = await issue1(userId, T("2092-05-20T12:00:00+05:30"), { buyerCountry: "US", buyerStateCode: null, currency: "USD", total: 2560 });
    const c = await issue1(userId, T("2092-06-02T12:00:00+05:30"), { buyerStateCode: "27", total: 349000 });
    const rows = await listInvoicesIn(fyPeriod("2092-93")!);
    const zip = unzipSync(await buildInvoiceZip(rows, fakePdf));
    expect(Object.keys(zip).sort()).toEqual([
      "GST-register.csv", "summary.csv",
      ...[a, b, c].map((i) => `invoices/${invoiceFileName(i!.number)}`),
    ].sort());
    expect(strFromU8(zip[`invoices/${invoiceFileName(a!.number)}`])).toBe(`%PDF fake ${a!.number}`);
    const register = strFromU8(zip["GST-register.csv"]).replace("﻿", "").split("\n");
    expect(register).toHaveLength(4);
    expect(register[1]).toContain('"Asha, ""Ace"" Rao"'); // quotes and commas survive
    const summary = strFromU8(zip["summary.csv"]).replace("﻿", "").split("\n");
    expect(summary[0]).toBe("Month,Currency,Type,Invoices,Taxable value,CGST,SGST,IGST,Total");
    expect(summary).toContain("2092-05,INR,B2C/B2B intra-state,1,1237.29,111.35,111.36,0.00,1460.00");
    expect(summary).toContain("2092-05,USD,Export,1,25.60,0.00,0.00,0.00,25.60"); // dollars are not added to rupees
    expect(summary).toContain("2092-06,INR,Inter-state,1,2957.63,0.00,0.00,532.37,3490.00");
  });

  it("stops, naming the invoice, when one PDF cannot be drawn", async () => {
    const rows = await listInvoicesIn(fyPeriod("2092-93")!);
    await expect(buildInvoiceZip(rows, async (i) => { if (i.id === rows[1].id) throw new Error("font missing"); return new Uint8Array([1]); }))
      .rejects.toThrow(`Could not draw invoice ${rows[1].number}: font missing`);
  });

  it("an empty period still gives a valid zip with header-only CSVs", async () => {
    const zip = unzipSync(await buildInvoiceZip([], fakePdf));
    expect(Object.keys(zip).sort()).toEqual(["GST-register.csv", "summary.csv"]);
    expect(registerCsv([]).split("\n")).toHaveLength(1);
    expect(summaryCsv([]).split("\n")).toHaveLength(1);
  });

  it("file names are safe", () => {
    expect(invoiceFileName("LTR/2026-27/0007")).toBe("Lettr-invoice-LTR-2026-27-0007.pdf");
  });
});

describe("the admin route", () => {
  const call = async (qs: string) => (await import("@/app/api/admin/invoices/export/route")).GET(new Request(`http://x/api/admin/invoices/export?${qs}`));

  it("is for the admin only", async () => {
    expect((await call("fy=2092-93")).status).toBe(404);
    signedIn = { id: userId, email: `ie-${userId}@example.com` };
    expect((await call("fy=2092-93")).status).toBe(404);
  });

  it("returns the CSV as before, and rejects bad input", async () => {
    signedIn = { id: userId, email: `ie-${userId}@example.com` };
    vi.stubEnv("ADMIN_EMAIL", signedIn.email);
    const csv = await call("month=2092-05");
    expect(csv.headers.get("content-type")).toContain("text/csv");
    expect((await csv.text()).split("\n")).toHaveLength(3);
    expect((await call("month=nope")).status).toBe(400);
    expect((await call("fy=2092-95")).status).toBe(400);
    expect((await call("month=2092-13&format=zip")).status).toBe(400);
    vi.unstubAllEnvs();
  });

  it("sends a real zip of real PDFs for a financial year, and logs it", async () => {
    signedIn = { id: userId, email: `ie-${userId}@example.com` };
    vi.stubEnv("ADMIN_EMAIL", signedIn.email);
    const res = await call("fy=2092-93");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/zip");
    expect(res.headers.get("content-disposition")).toContain("lettr-invoices-FY-2092-93.zip");
    const zip = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const pdfs = Object.keys(zip).filter((k) => k.startsWith("invoices/"));
    expect(pdfs).toHaveLength(3);
    for (const k of pdfs) expect(strFromU8(zip[k].slice(0, 5))).toBe("%PDF-");
    const month = await call("month=2092-05&format=zip");
    expect(Object.keys(unzipSync(new Uint8Array(await month.arrayBuffer()))).filter((k) => k.startsWith("invoices/"))).toHaveLength(2);
    expect((await listAdminAuditLog(10)).some((l) => l.action === "invoice_zip_downloaded" && l.admin_user_id === userId && l.detail === "FY 2092-93, 3 invoices")).toBe(true);
    vi.unstubAllEnvs();
  }, 60_000);

  it("refuses a year over the limit and names the months to download instead", async () => {
    signedIn = { id: userId, email: `ie-${userId}@example.com` };
    vi.stubEnv("ADMIN_EMAIL", signedIn.email);
    await pool.query(
      `INSERT INTO invoices (id, number, financial_year, serial, user_id, issued_at, buyer_name, buyer_email, buyer_country, description, sac, seller_gstin, currency, total, taxable, cgst, sgst, igst, tax_type, payment_ref)
       SELECT gen_random_uuid()::text, 'BULK/' || g, '2093-94', 100000 + g, NULL, '2093-06-01T00:00:00Z'::timestamptz + g * interval '1 minute', 'Bulk', 'bulk@example.com', 'IN', 'x', '998439', '09AAAAA0000A1Z5', 'INR', 100, 85, 8, 7, 0, 'intra', 'bulk-' || g || '-' || $1::text
       FROM generate_series(1, ${MAX_ZIP_INVOICES + 1}) g`,
      [randomUUID()]
    );
    const res = await call("fy=2093-94");
    expect(res.status).toBe(413);
    const body = await res.json();
    expect(body.count).toBe(MAX_ZIP_INVOICES + 1);
    expect(body.months).toHaveLength(12);
    expect(body.months[0]).toBe("2093-04");
    vi.unstubAllEnvs();
  });
});
