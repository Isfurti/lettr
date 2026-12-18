import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin-auth";
import { AdminSidebar } from "@/components/AdminSidebar";
import { AdminStatCard } from "@/components/AdminWidgets";
import { jobsStorage, latestRunPerSource } from "@/lib/jobs-db";
import { providerOf } from "@/lib/jobs/sources";
import { formatDateTime } from "@/lib/format-date";
import { reportedJobs } from "@/lib/job-reports";
import { JobReportActions } from "@/components/admin/JobReportActions";
import { REPORT_REASONS, REPORT_REASON_LABEL } from "@/lib/job-report-reasons";

export const metadata: Metadata = { title: "Jobs | Lettr Admin" };
export const dynamic = "force-dynamic";

function mb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

function seconds(start: Date, end: Date | null): string {
  if (!end) return "running or stopped";
  return `${Math.max(0, Math.round((new Date(end).getTime() - new Date(start).getTime()) / 1000))} s`;
}

export default async function AdminJobsPage() {
  await requireAdmin();
  const [runs, storage, reported] = await Promise.all([latestRunPerSource(), jobsStorage(), reportedJobs(50)]);

  const failing = runs.filter((r) => r.error && !r.error.startsWith("removal skipped"));
  const notes = runs.filter((r) => r.error?.startsWith("removal skipped"));
  const active = storage.byStatus.active ?? 0;

  // One line per provider: how many boards, how many failed, how many jobs show.
  const byProvider = new Map<string, { boards: number; failing: number; jobs: number }>();
  for (const r of runs) {
    const id = r.source.split(":")[0];
    const row = byProvider.get(id) ?? { boards: 0, failing: 0, jobs: 0 };
    row.boards++;
    row.jobs += r.active;
    if (r.error && !r.error.startsWith("removal skipped")) row.failing++;
    byProvider.set(id, row);
  }

  return (
    <div className="flex-1 flex flex-col lg:flex-row admin-shell">
      <AdminSidebar />
      <main className="flex-1 min-w-0 px-4 sm:px-10 py-6 sm:py-10 w-full max-w-6xl">
        <h1 className="font-brand font-extrabold text-[36px] tracking-tight mb-1">Jobs</h1>
        <p className="text-ink-soft text-sm mb-6">
          Source health: the latest run of every company board and feed. Problems are listed first.{" "}
          <a href="/admin/jobs/probe" className="underline">Check new company names</a>
        </p>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          <AdminStatCard label="Jobs showing" value={active.toLocaleString()} sub={`${storage.jobsRows.toLocaleString()} stored in all`} />
          <AdminStatCard label="Sources" value={runs.length.toLocaleString()} sub={`${failing.length} failed on the last run`} />
          <AdminStatCard label="Jobs table" value={mb(storage.jobsBytes)} sub={`with indexes · average description ${Math.round(storage.avgDescriptionBytes / 1024)} KB`} />
          <AdminStatCard label="Whole database" value={mb(storage.databaseBytes)} sub="measure this against your plan's limit" />
        </div>

        <div className="bg-white border border-rule rounded-xl overflow-x-auto mb-8">
          <div className="px-6 py-3 border-b border-rule">
            <p className="text-xs uppercase tracking-wide text-ink-soft font-medium">Reported by members</p>
          </div>
          {reported.length === 0 ? (
            <p className="px-6 py-4 text-sm text-ink-soft">No job has been reported.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-ink-soft">
                  <th className="px-6 py-2 font-medium">Job</th>
                  <th className="px-3 py-2 font-medium">Reports</th>
                  <th className="px-3 py-2 font-medium">Reasons</th>
                  <th className="px-3 py-2 font-medium">Last</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Action</th>
                </tr>
              </thead>
              <tbody>
                {reported.map((r) => (
                  <tr key={r.slug} className="border-t border-rule align-top">
                    <td className="px-6 py-2">
                      <a href={`/jobs/${r.slug}`} className="underline">
                        {r.title}
                      </a>
                      <span className="block text-xs text-ink-soft">{r.companyName}</span>
                    </td>
                    <td className="px-3 py-2 font-medium">{r.total}</td>
                    <td className="px-3 py-2 text-xs">
                      {REPORT_REASONS.filter((k) => r.byReason[k] > 0)
                        .map((k) => `${REPORT_REASON_LABEL[k]}: ${r.byReason[k]}`)
                        .join(" · ")}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">{formatDateTime(r.lastReportedAt)}</td>
                    <td className="px-3 py-2">
                      {r.status}
                      {r.warned ? " · warning shown" : ""}
                    </td>
                    <td className="px-3 py-2">
                      <JobReportActions slug={r.slug} status={r.status} hiddenReason={r.hiddenReason} warned={r.warned} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {runs.length === 0 ? (
          <div className="bg-white border border-rule rounded-xl p-6 text-sm text-ink-soft">
            No ingestion run has been recorded yet. Call <code>/api/cron/jobs-ingest/0</code> with the cron secret, or wait for the scheduled run.
          </div>
        ) : (
          <>
            <div className="bg-white border border-rule rounded-xl overflow-x-auto mb-8">
              <div className="px-6 py-3 border-b border-rule">
                <p className="text-xs uppercase tracking-wide text-ink-soft font-medium">By provider</p>
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-ink-soft">
                    <th className="px-6 py-2 font-medium">Provider</th>
                    <th className="px-3 py-2 font-medium">Sources</th>
                    <th className="px-3 py-2 font-medium">Failed</th>
                    <th className="px-3 py-2 font-medium">Jobs showing</th>
                  </tr>
                </thead>
                <tbody>
                  {[...byProvider.entries()].map(([id, p]) => (
                    <tr key={id} className="border-t border-rule">
                      <td className="px-6 py-2">{providerOf(id)?.label ?? id}</td>
                      <td className="px-3 py-2">{p.boards}</td>
                      <td className={`px-3 py-2 ${p.failing ? "text-red-700 font-medium" : ""}`}>{p.failing}</td>
                      <td className="px-3 py-2">{p.jobs.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-white border border-rule rounded-xl overflow-x-auto">
              <div className="px-6 py-3 border-b border-rule flex items-center justify-between gap-3">
                <p className="text-xs uppercase tracking-wide text-ink-soft font-medium">Latest run of each source</p>
                {notes.length > 0 && <p className="text-xs text-amber-800">{notes.length} had removal skipped (feed shrank by more than half or came back empty)</p>}
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-ink-soft">
                    <th className="px-6 py-2 font-medium">Source</th>
                    <th className="px-3 py-2 font-medium">Ran</th>
                    <th className="px-3 py-2 font-medium">Time</th>
                    <th className="px-3 py-2 font-medium">Listed</th>
                    <th className="px-3 py-2 font-medium">New</th>
                    <th className="px-3 py-2 font-medium">Removed</th>
                    <th className="px-3 py-2 font-medium">Showing</th>
                    <th className="px-3 py-2 font-medium">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((r) => {
                    const hard = r.error && !r.error.startsWith("removal skipped");
                    return (
                      <tr key={r.source} className="border-t border-rule align-top">
                        <td className="px-6 py-2 font-mono text-xs">{r.source}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{formatDateTime(r.started_at)}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{seconds(r.started_at, r.finished_at)}</td>
                        <td className="px-3 py-2">{r.fetched}</td>
                        <td className="px-3 py-2">{r.inserted}</td>
                        <td className="px-3 py-2">{r.removed}</td>
                        <td className="px-3 py-2">{r.active}</td>
                        <td className="px-3 py-2">
                          {r.error ? (
                            <span className={`text-xs ${hard ? "text-red-700" : "text-amber-800"} break-words`}>{r.error}</span>
                          ) : (
                            <span className="text-xs font-mono uppercase px-2 py-0.5 rounded-xl bg-green-50 text-green-800">OK</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
