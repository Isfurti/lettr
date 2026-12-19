import { NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { requireAdminApi } from "@/lib/admin-auth";
import { listInvoices, logAdminAction } from "@/lib/db";
import { InvoicePdf } from "@/components/InvoicePdf";
import { SELLER } from "@/lib/company";
import { buildInvoiceZip, fyPeriod, listInvoicesIn, MAX_ZIP_INVOICES, monthPeriod, monthsIn, registerCsv } from "@/lib/invoice-export";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Admin only.
 *   ?month=2026-10               the month's register as a CSV
 *   ?month=2026-10&format=zip    a zip of the month: invoices/, GST-register.csv, summary.csv
 *   ?fy=2026-27                  the same zip for a financial year (1 April to 31 March, India time)
 * A year with more than MAX_ZIP_INVOICES invoices is refused with the months to download one by one.
 */
export async function GET(req: Request) {
  const admin = await requireAdminApi();
  if (!admin) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const q = new URL(req.url).searchParams;
  const fy = q.get("fy");
  const month = q.get("month") ?? "";
  const wantsZip = q.get("format") === "zip" || fy !== null;

  if (!wantsZip) {
    if (!/^\d{4}-\d{2}$/.test(month)) return NextResponse.json({ error: "Use ?month=YYYY-MM" }, { status: 400 });
    const rows = await listInvoices(month);
    return new NextResponse(registerCsv(rows), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="lettr-invoices-${month}.csv"` },
    });
  }

  const period = fy !== null ? fyPeriod(fy) : monthPeriod(month);
  if (!period) return NextResponse.json({ error: "Use ?fy=2026-27 or ?month=YYYY-MM&format=zip" }, { status: 400 });
  if (!SELLER) return NextResponse.json({ error: "Invoices aren't available yet." }, { status: 404 });
  const seller = SELLER;

  const rows = await listInvoicesIn(period);
  if (rows.length > MAX_ZIP_INVOICES) {
    return NextResponse.json(
      { error: `${rows.length} invoices is too many for one zip. Download it one month at a time.`, count: rows.length, months: monthsIn(period) },
      { status: 413 }
    );
  }
  let zip: Uint8Array;
  try {
    zip = await buildInvoiceZip(rows, async (invoice) => new Uint8Array(await renderToBuffer(InvoicePdf({ invoice, seller }))));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not build the zip" }, { status: 500 });
  }
  await logAdminAction({ adminUserId: admin.id, action: "invoice_zip_downloaded", detail: `${period.kind === "fy" ? "FY " : ""}${period.key}, ${rows.length} invoices` });
  return new NextResponse(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="lettr-invoices-${period.kind === "fy" ? "FY-" : ""}${period.key}.zip"`,
      "Cache-Control": "no-store",
    },
  });
}
