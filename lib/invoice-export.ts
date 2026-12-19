import { zipSync } from "fflate";
import pool, { ensureSchema, type InvoiceRow } from "./db";

/** More invoices than this will not fit in one run on Vercel (300 s); the admin gets a link per month instead. [Guessing] */
export const MAX_ZIP_INVOICES = 500;

const IST_MS = 5.5 * 60 * 60 * 1000;

export type Period =
  | { kind: "month"; key: string; from: Date; to: Date }
  | { kind: "fy"; key: string; from: Date; to: Date };

/** Midnight at the start of this India-time month, as a real instant. */
const istMonthStart = (year: number, month0: number) => new Date(Date.UTC(year, month0, 1) - IST_MS);

/** "2026-10" → that India-time month. null when it isn't a real month. */
export function monthPeriod(month: string): Period | null {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return null;
  return { kind: "month", key: month, from: istMonthStart(y, mo - 1), to: istMonthStart(y, mo) };
}

/** "2026-27" → 1 April 2026 00:00 to 1 April 2027 00:00 India time. null unless the two years follow each other. */
export function fyPeriod(fy: string): Period | null {
  const m = /^(\d{4})-(\d{2})$/.exec(fy);
  if (!m) return null;
  const y = Number(m[1]);
  if (Number(m[2]) !== (y + 1) % 100) return null;
  return { kind: "fy", key: fy, from: istMonthStart(y, 3), to: istMonthStart(y + 1, 3) };
}

/** The months (YYYY-MM) a period covers, for the "one zip per month" fallback. */
export function monthsIn(p: Period): string[] {
  const out: string[] = [];
  const start = new Date(p.from.getTime() + IST_MS);
  let y = start.getUTCFullYear();
  let mo = start.getUTCMonth();
  for (let i = 0; i < (p.kind === "fy" ? 12 : 1); i++) {
    out.push(`${y}-${String(mo + 1).padStart(2, "0")}`);
    mo++;
    if (mo === 12) { mo = 0; y++; }
  }
  return out;
}

export async function listInvoicesIn(p: Period): Promise<InvoiceRow[]> {
  await ensureSchema();
  const res = await pool.query("SELECT * FROM invoices WHERE issued_at >= $1 AND issued_at < $2 ORDER BY issued_at ASC, number ASC", [p.from, p.to]);
  return res.rows;
}

export async function countInvoicesIn(p: Period): Promise<number> {
  await ensureSchema();
  const res = await pool.query("SELECT count(*)::int AS n FROM invoices WHERE issued_at >= $1 AND issued_at < $2", [p.from, p.to]);
  return res.rows[0].n;
}

const csvCell = (v: string | number | null) => {
  const s = v === null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** Text from a customer must not run as a formula when the CA opens the file in Excel. */
const textCell = (v: string | null) => (v !== null && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
const money = (minor: number) => (minor / 100).toFixed(2);
const istDate = (d: string | Date) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const taxLabel = (t: string) => (t === "intra" ? "B2C/B2B intra-state" : t === "inter" ? "Inter-state" : "Export");

/** The register the CA files from: one line per invoice. */
export function registerCsv(rows: InvoiceRow[]): string {
  const header = [
    "Invoice number", "Date", "Buyer name", "Buyer email", "Buyer GSTIN", "Place of supply (state code)", "Buyer country",
    "Type", "SAC", "Currency", "Taxable value", "CGST", "SGST", "IGST", "Total", "Payment reference",
  ];
  const lines = rows.map((r) =>
    [
      r.number, istDate(r.issued_at), textCell(r.buyer_name), textCell(r.buyer_email), textCell(r.buyer_gstin), r.buyer_state_code, r.buyer_country,
      taxLabel(r.tax_type), r.sac, r.currency, money(r.taxable), money(r.cgst), money(r.sgst), money(r.igst), money(r.total), textCell(r.payment_ref),
    ].map(csvCell).join(",")
  );
  return [header.join(","), ...lines].join("\n");
}

/** Totals per month, currency and tax type. Currencies are never added together. */
export function summaryCsv(rows: InvoiceRow[]): string {
  const groups = new Map<string, { month: string; currency: string; type: string; n: number; taxable: number; cgst: number; sgst: number; igst: number; total: number }>();
  for (const r of rows) {
    const month = istDate(r.issued_at).slice(0, 7);
    const key = `${month}|${r.currency}|${r.tax_type}`;
    const g = groups.get(key) ?? { month, currency: r.currency, type: r.tax_type, n: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 };
    g.n++; g.taxable += r.taxable; g.cgst += r.cgst; g.sgst += r.sgst; g.igst += r.igst; g.total += r.total;
    groups.set(key, g);
  }
  const header = ["Month", "Currency", "Type", "Invoices", "Taxable value", "CGST", "SGST", "IGST", "Total"];
  const lines = [...groups.values()]
    .sort((a, b) => a.month.localeCompare(b.month) || a.currency.localeCompare(b.currency) || a.type.localeCompare(b.type))
    .map((g) => [g.month, g.currency, taxLabel(g.type), g.n, money(g.taxable), money(g.cgst), money(g.sgst), money(g.igst), money(g.total)].map(csvCell).join(","));
  return [header.join(","), ...lines].join("\n");
}

/** "LTR/2026-27/0001" → "Lettr-invoice-LTR-2026-27-0001.pdf" */
export const invoiceFileName = (number: string) => `Lettr-invoice-${number.replace(/[^A-Za-z0-9.-]+/g, "-")}.pdf`;

/**
 * invoices/<one PDF each>, GST-register.csv and summary.csv. The PDFs are drawn one after another
 * (react-pdf is heavy) and a single failure stops the whole zip: a tax archive must never silently miss an invoice.
 */
export async function buildInvoiceZip(rows: InvoiceRow[], renderPdf: (invoice: InvoiceRow) => Promise<Uint8Array>): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {};
  for (const inv of rows) {
    let pdf: Uint8Array;
    try {
      pdf = await renderPdf(inv);
    } catch (e) {
      throw new Error(`Could not draw invoice ${inv.number}: ${e instanceof Error ? e.message : String(e)}`);
    }
    files[`invoices/${invoiceFileName(inv.number)}`] = [pdf, { level: 0 }]; // PDFs are already compressed
  }
  files["GST-register.csv"] = enc.encode("﻿" + registerCsv(rows)); // BOM so Excel reads ₹ names and accents correctly
  files["summary.csv"] = enc.encode("﻿" + summaryCsv(rows));
  return zipSync(files);
}
