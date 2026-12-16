import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin-auth";
import { AdminSidebar } from "@/components/AdminSidebar";
import { AdminStatCard } from "@/components/AdminWidgets";
import { jobsStorage } from "@/lib/jobs-db";
import { INDIA_CANDIDATES } from "@/lib/jobs/candidates-india";
import { estimateBytes, runProbe, type Attempt, type CandidateResult } from "@/lib/jobs/probe";
import { providerOf } from "@/lib/jobs/sources";

export const metadata: Metadata = { title: "Check boards | Lettr Admin" };
export const dynamic = "force-dynamic";
// 55 companies at three providers each; the check stops starting companies at BUDGET_MS.
export const maxDuration = 120;
const BUDGET_MS = 90_000;
const HARD_STOP_MS = 110_000;

function mb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

function hits(r: CandidateResult): Attempt[] {
  return r.attempts.filter((a) => a.outcome === "found");
}

export default async function ProbePage({ searchParams }: { searchParams: Promise<{ run?: string }> }) {
  await requireAdmin();
  const { run } = await searchParams;
  const ran = run === "1";

  let results: CandidateResult[] = [];
  let elapsedMs = 0;
  if (ran) {
    const out = await runProbe(INDIA_CANDIDATES, { budgetMs: BUDGET_MS, hardStopMs: HARD_STOP_MS });
    results = out.results;
    elapsedMs = out.elapsedMs;
  }
  const storage = await jobsStorage();

  const withHits = results.filter((r) => hits(r).length > 0);
  const noHits = results.filter((r) => r.checked && hits(r).length === 0);
  const notChecked = results.filter((r) => !r.checked);
  // A company at two providers is counted once, from the provider with more jobs.
  const best = withHits.map((r) => hits(r).reduce((a, b) => (b.jobs > a.jobs ? b : a)));
  const totalJobs = best.reduce((n, a) => n + a.jobs, 0);
  const indiaJobs = best.reduce((n, a) => n + a.india, 0);
  const est = estimateBytes(totalJobs, storage);

  return (
    <div className="flex-1 flex flex-col lg:flex-row admin-shell">
      <AdminSidebar />
      <main className="flex-1 min-w-0 px-4 sm:px-10 py-6 sm:py-10 w-full max-w-6xl">
        <h1 className="font-brand font-extrabold text-[36px] tracking-tight mb-1">Check boards</h1>
        <p className="text-ink-soft text-sm mb-6">
          Tries {INDIA_CANDIDATES.length} India-hiring company names at Greenhouse, Lever and Ashby. It only reads the public feeds and saves nothing.
          Names are guesses, so check the sample jobs to be sure a board is the right company.
        </p>

        {!ran ? (
          <div className="bg-white border border-rule rounded-xl p-6 text-sm">
            <p className="mb-4 text-ink-soft">The check takes up to two minutes. Keep this page open until it finishes.</p>
            {/* A plain link on purpose: the check runs when the page loads with ?run=1. */}
            <a href="/admin/jobs/probe?run=1" className="inline-block bg-ink text-white rounded-xl px-5 py-2 text-sm font-medium hover:opacity-90">
              Run the check
            </a>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
              <AdminStatCard label="Names that work" value={`${withHits.length} of ${results.length}`} sub={`${noHits.length} found nothing, ${notChecked.length} not tried`} />
              <AdminStatCard label="Jobs found" value={totalJobs.toLocaleString()} sub={`${indiaJobs.toLocaleString()} read as India`} />
              <AdminStatCard
                label="Space they would use"
                value={mb(est.bytes)}
                sub={est.measured ? "from the average stored job" : "a guess of 8 KB a job: nothing stored to measure yet"}
              />
              <AdminStatCard label="Whole database now" value={mb(storage.databaseBytes)} sub={`check took ${Math.round(elapsedMs / 1000)} s`} />
            </div>

            <div className="bg-white border border-rule rounded-xl overflow-x-auto mb-8">
              <div className="px-6 py-3 border-b border-rule">
                <p className="text-xs uppercase tracking-wide text-ink-soft font-medium">Names that work</p>
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-ink-soft">
                    <th className="px-6 py-2 font-medium">Company asked for</th>
                    <th className="px-3 py-2 font-medium">Board</th>
                    <th className="px-3 py-2 font-medium">Jobs</th>
                    <th className="px-3 py-2 font-medium">India</th>
                    <th className="px-3 py-2 font-medium">Name the feed gives</th>
                    <th className="px-3 py-2 font-medium">Sample jobs</th>
                  </tr>
                </thead>
                <tbody>
                  {withHits.flatMap((r) =>
                    hits(r).map((a) => (
                      <tr key={`${r.company}-${a.provider}-${a.slug}`} className="border-t border-rule align-top">
                        <td className="px-6 py-2">{r.company}</td>
                        <td className="px-3 py-2 font-mono text-xs">
                          {providerOf(a.provider)?.label ?? a.provider}: {a.slug}
                        </td>
                        <td className="px-3 py-2">{a.jobs}</td>
                        <td className="px-3 py-2">{a.india}</td>
                        <td className="px-3 py-2 text-xs">
                          {a.feedCompany}
                          {a.provider !== "greenhouse" && <span className="text-ink-soft"> (guessed from the board name)</span>}
                        </td>
                        <td className="px-3 py-2 text-xs">
                          {a.samples.map((s, i) => (
                            <div key={i}>
                              {s.title} <span className="text-ink-soft">· {s.location || "no place given"}</span>
                            </div>
                          ))}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="bg-white border border-rule rounded-xl p-6 text-sm">
              <p className="text-xs uppercase tracking-wide text-ink-soft font-medium mb-2">Found nothing</p>
              <p className="mb-4">{noHits.map((r) => r.company).join(", ") || "None"}</p>
              {notChecked.length > 0 && (
                <>
                  <p className="text-xs uppercase tracking-wide text-ink-soft font-medium mb-2">Not tried (time ran out)</p>
                  <p>{notChecked.map((r) => r.company).join(", ")}</p>
                </>
              )}
              <p className="text-ink-soft mt-4">
                An empty board and a missing board can look the same at some providers, so &quot;found nothing&quot; does not prove a company has no board.
              </p>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
