import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin-auth";
import { listProfileReports } from "@/lib/member-profile";
import { REPORT_REASON_LABELS } from "@/lib/report-reasons";
import { formatDate } from "@/lib/format-date";
import { AdminSidebar } from "@/components/AdminSidebar";
import { ProfileReportActions } from "@/components/ProfileReportActions";

export const metadata: Metadata = { title: "Profiles | Lettr Admin" };
export const dynamic = "force-dynamic";

export default async function AdminProfilesPage() {
  await requireAdmin();
  const reports = await listProfileReports();
  const open = reports.filter((r) => r.status === "open").length;

  return (
    <div className="flex-1 flex flex-col lg:flex-row admin-shell">
      <AdminSidebar />
      <main className="flex-1 min-w-0 px-4 sm:px-10 py-6 sm:py-10 w-full max-w-4xl">
        <h1 className="font-brand font-extrabold text-[36px] tracking-tight mb-1">Profiles</h1>
        <p className="text-ink-soft mb-8">Reports about member profiles. Taking a profile down hides it at once and marks its open reports as actioned. Every action goes to the audit log.</p>
        <p className="mb-4 font-bold">{open} open {open === 1 ? "report" : "reports"}</p>
        {reports.length === 0 ? (
          <p className="bg-white border border-rule rounded-xl p-6">No reports yet.</p>
        ) : (
          <div className="space-y-3">
            {reports.map((r) => (
              <article key={r.id} className="bg-white border border-rule rounded-xl p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold">{REPORT_REASON_LABELS[r.reason]}</p>
                  <span className={`text-xs font-bold rounded-full px-3 py-1 ${r.status === "open" ? "bg-yellow-100 text-yellow-800" : "bg-sand text-ink-soft"}`}>{r.status}</span>
                </div>
                <p className="text-sm text-ink-soft mt-1">
                  About {r.owner_name || r.owner_email || "a deleted member"}
                  {r.owner_email && r.owner_name ? ` (${r.owner_email})` : ""} · reported by {r.reporter_email} · {formatDate(r.created_at)}
                </p>
                {r.details && <p className="text-sm mt-2 whitespace-pre-wrap">{r.details}</p>}
                {r.disabled_at && <p className="text-sm mt-2 font-bold text-red-700">Taken down{r.disabled_reason ? `: ${r.disabled_reason}` : ""}</p>}
                {r.slug && <p className="text-xs mt-2 break-all"><a className="underline" href={`/p/${r.slug}`}>/p/{r.slug}</a></p>}
                {r.owner_email && <ProfileReportActions userId={r.profile_user_id} reportId={r.id} status={r.status} takenDown={Boolean(r.disabled_at)} />}
              </article>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
