import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin-auth";
import { AdminSidebar } from "@/components/AdminSidebar";
import { AdminStatCard } from "@/components/AdminWidgets";
import { jobsStorage } from "@/lib/jobs-db";
import { INDIA_CANDIDATES } from "@/lib/jobs/candidates-india";
import { US_CANDIDATES } from "@/lib/jobs/candidates-us";
import { estimateBytes, runProbe, summarize, type Attempt, type CandidateResult } from "@/lib/jobs/probe";
import { providerOf } from "@/lib/jobs/sources";

export const metadata: Metadata = { title: "Check boards | Lettr Admin" };
export const dynamic = "force-dynamic";
// about 45 companies, three providers each for a guessed name; the check stops starting companies at BUDGET_MS.
export const maxDuration = 120;
const BUDGET_MS = 90_000;
const HARD_STOP_MS = 110_000;

function mb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

function hits(r: CandidateResult): Attempt[] {
  return r.attempts.filter((a) => a.outcome === "found");
}

export default async function ProbePage({ searchParams }: { searchParams: Promise<{ run?: string; region?: string }> }) {
  await requireAdmin();
  const { run, region: regionParam } = await searchParams;
  const ran = run === "1";
  const us = regionParam === "us";
  const candidates = us ? US_CANDIDATES : INDIA_CANDIDATES;
  const where = us ? "US" : "India";
  const base = us ? "/admin/jobs/probe?region=us" : "/admin/jobs/probe";

  let results: CandidateResult[] = [];
  let elapsedMs = 0;
  // The database is read first and alongside the check, so a slow answer cannot eat the time left at the end.
  const storagePromise = jobsStorage();
  if (ran) {
    const out = await runProbe(candidates, { budgetMs: BUDGET_MS, hardStopMs: HARD_STOP_MS, region: us ? "US" : "IN" });
    results = out.results;
    elapsedMs = out.elapsedMs;
  }
  const storage = await storagePromise;
  const { withHits, notChecked, couldNot, emptyOnly, nothing, totalJobs, indiaJobs, usJobs } = summarize(results);
  const regionJobs = us ? usJobs : indiaJobs;
  const est = estimateBytes(totalJobs, storage);

  return (
    <div className="flex-1 flex flex-col lg:flex-row admin-shell">
      <AdminSidebar />
      <main className="flex-1 min-w-0 px-4 sm:px-10 py-6 sm:py-10 w-full max-w-6xl">
        <h1 className="font-brand font-extrabold text-[36px] tracking-tight mb-1">Check boards</h1>
        <p className="text-ink-soft text-sm mb-6">
          Tries {candidates.length} {where}-hiring company names at Greenhouse, Lever and Ashby, or at the one provider a search pointed to. It only reads the public feeds and saves no jobs.
          Names are guesses, so check the sample jobs to be sure a board is the right company.{" "}
          <a href={us ? "/admin/jobs/probe" : "/admin/jobs/probe?region=us"} className="underline">
            {us ? "Check India names instead" : "Check US names instead"}
          </a>
        </p>

        {!ran ? (
          <div className="bg-white border border-rule rounded-xl p-6 text-sm">
            <p className="mb-4 text-ink-soft">The check takes up to two minutes. Keep this page open until it finishes.</p>
            {/* A plain link on purpose: the check runs when the page loads with ?run=1. */}
            <a href={`${base}${us ? "&" : "?"}run=1`} className="inline-block bg-ink text-white rounded-xl px-5 py-2 text-sm font-medium hover:opacity-90">
              Run the check
            </a>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
              <AdminStatCard label="Names that work" value={`${withHits.length} of ${results.length}`} sub={`${nothing.length} found nothing, ${couldNot.length + notChecked.length} not properly checked`} />
              <AdminStatCard label="Jobs found" value={totalJobs.toLocaleString()} sub={`${regionJobs.toLocaleString()} read as ${where}`} />
              <AdminStatCard
                label="Space they would use"
                value={mb(est.bytes)}
                sub={`rough: ${Math.round(est.perJob / 1024)} KB a job, the larger of 8 KB and the stored average`}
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
                    <th className="px-3 py-2 font-medium">{where}</th>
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
                        <td className="px-3 py-2">{us ? a.us : a.india}</td>
                        <td className="px-3 py-2 text-xs">
                          {a.feedCompany}
                          {(a.provider === "lever" || a.provider === "ashby") && <span className="text-ink-soft"> (guessed from the board name)</span>}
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

            <div className="bg-white border border-rule rounded-xl p-6 text-sm space-y-4">
              <Group title="Could not be checked: an error, a time-out, or time ran out (run again, or try one by hand)">
                {couldNot.map((r) => `${r.company}${r.cutOff ? " (cut off)" : ""}`)}
              </Group>
              <Group title="Board exists but has no jobs right now (Ashby and SmartRecruiters answer the same for a missing name, so be careful there)">
                {emptyOnly.map((r) => `${r.company} (${r.attempts.filter((a) => a.outcome === "empty").map((a) => `${a.provider}: ${a.slug}`).join(", ")})`)}
              </Group>
              <Group title="Found nothing at the providers tried">{nothing.map((r) => r.company)}</Group>
              {notChecked.length > 0 && <Group title="Not tried (time ran out)">{notChecked.map((r) => r.company)}</Group>}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

function Group({ title, children }: { title: string; children: string[] }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-wide text-ink-soft font-medium mb-1">{title}</p>
      <p>{children.join(", ") || "None"}</p>
    </div>
  );
}
