import { describe, it, expect, afterAll, beforeAll, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import pool, { createUser } from "@/lib/db";
import { ReportForm, ReportSent } from "@/components/jobs/ReportJob";
import {
  REPORT_REASONS,
  REPORT_REASON_LABEL,
  isReportReason,
} from "@/lib/job-report-reasons";
import { reportJob, reportedJobs } from "@/lib/job-reports";
import { exportJobData, deleteAllJobData } from "@/lib/job-data";
import { JobActions } from "@/components/jobs/JobActions";
import { setJobHidden, setJobWarning } from "@/lib/job-admin";
import {
  jobContinue,
  parseJobContinue,
  afterSignIn,
} from "@/lib/after-sign-in";

let sessionStatus: "authenticated" | "unauthenticated" | "loading" =
  "unauthenticated";
vi.mock("next-auth/react", () => ({
  useSession: () => ({ status: sessionStatus }),
  signIn: vi.fn(),
}));

let signedIn: string | null = null;
let adminEmail: string | null = null;
vi.mock("@/lib/auth", () => ({
  auth: async () =>
    signedIn
      ? { user: { id: signedIn, email: adminEmail ?? undefined } }
      : null,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const users: string[] = [];
const jobs: string[] = [];

async function member() {
  const id = randomUUID();
  users.push(id);
  await createUser({
    id,
    email: `rp-${id}@example.com`,
    passwordHash: "x",
    countryCode: "IN",
    pricingTier: "value",
  });
  return id;
}
async function job(status = "active") {
  const id = randomUUID();
  jobs.push(id);
  const slug = `rp-${id.replace(/-/g, "").slice(0, 12)}`;
  await pool.query(
    `INSERT INTO jobs (id, source, source_job_id, company_name, title, apply_url, slug, status, expires_at)
     VALUES ($1, 'test', $1, 'Acme', 'Report test role', 'https://e.com/x', $2, $3, now() + interval '10 days')`,
    [id, slug, status],
  );
  return slug;
}
const post = async (slug: string, body: unknown) => {
  const { POST } = await import("@/app/api/jobs/[slug]/report/route");
  return POST(
    new Request("http://x/api", { method: "POST", body: JSON.stringify(body) }),
    { params: Promise.resolve({ slug }) },
  );
};

afterAll(async () => {
  if (jobs.length)
    await pool.query("DELETE FROM jobs WHERE id = ANY($1)", [jobs]);
  if (users.length)
    await pool.query("DELETE FROM users WHERE id = ANY($1)", [users]);
  await pool.end();
});

describe("the report dialog", () => {
  const form = (
    reason: (typeof REPORT_REASONS)[number] | null,
    error: string | null = null,
  ) =>
    renderToStaticMarkup(
      <ReportForm
        title="Data Analyst"
        company="Acme"
        reason={reason}
        busy={false}
        error={error}
        onPick={() => {}}
        onSend={() => {}}
        onCancel={() => {}}
      />,
    );

  it("asks about this job and offers the five reasons in the design's words, as one choice", () => {
    const h = form(null);
    expect(h).toContain("What is wrong with Data Analyst · Acme?");
    for (const r of REPORT_REASONS) expect(h).toContain(REPORT_REASON_LABEL[r]);
    expect(h).toContain("Asks me to pay a fee");
    expect(h).toContain("Asks me to move to WhatsApp or Telegram");
    expect((h.match(/type="radio"/g) ?? []).length).toBe(5);
    expect(h).toContain("<fieldset");
    expect(h).toContain("<legend");
  });
  it("cannot be sent until a reason is picked, and marks the one picked", () => {
    expect(form(null)).toMatch(/<button[^>]*disabled=""[^>]*>Send report/);
    const h = form("fake");
    expect(h).not.toMatch(/<button[^>]*disabled=""[^>]*>Send report/);
    expect(h).toMatch(
      /checked=""[^>]*\/><span class="font-bold">Looks fake or misleading/,
    );
  });
  it("shows a problem in words, and the thank-you says what happens next", () => {
    expect(form("fee", "Too many reports. Try again later.")).toContain(
      "Too many reports. Try again later.",
    );
    const s = renderToStaticMarkup(<ReportSent onDone={() => {}} />);
    expect(s).toContain("Thanks, we got your report");
    expect(s).toContain("Our team checks reported jobs.");
    expect(s).not.toContain("takes down"); // nothing in the app takes a job down by itself
    expect(s).toContain("Done");
  });
  it("only accepts the five reasons", () => {
    expect(REPORT_REASONS.every(isReportReason)).toBe(true);
    for (const bad of ["", "scam", "FEE", null, undefined, 3])
      expect(isReportReason(bad)).toBe(false);
  });
});

describe("reporting a job", () => {
  it("records one report per member and job, whatever is sent again", async () => {
    const u = await member();
    const slug = await job();
    expect(await reportJob(u, slug, "fee")).toBe("reported");
    expect(await reportJob(u, slug, "fake")).toBe("already");
    const { rows } = await pool.query(
      "SELECT reason FROM job_reports r JOIN jobs j ON j.id = r.job_id WHERE j.slug = $1",
      [slug],
    );
    expect(rows).toEqual([{ reason: "fee" }]); // the first stands
  });
  it("cannot report a job that is gone or hidden", async () => {
    const u = await member();
    expect(await reportJob(u, "no-such-job", "fee")).toBe("missing");
    expect(await reportJob(u, await job("hidden"), "fee")).toBe("missing");
  });
  it("counts reports per job and reason for the admin, without who sent them", async () => {
    const [a, b, c] = [await member(), await member(), await member()];
    const slug = await job();
    await reportJob(a, slug, "fee");
    await reportJob(b, slug, "fee");
    await reportJob(c, slug, "closed");
    const row = (await reportedJobs(500)).find((r) => r.slug === slug)!;
    expect(row.total).toBe(3);
    expect(row.byReason).toEqual({
      fee: 2,
      messaging: 0,
      fake: 0,
      closed: 1,
      other: 0,
    });
    expect(JSON.stringify(row)).not.toContain(a);
  });
  it("keeps the report, and drops the link to the member, when the account is deleted", async () => {
    const u = await member();
    const slug = await job();
    await reportJob(u, slug, "other");
    await pool.query("DELETE FROM users WHERE id = $1", [u]);
    const { rows } = await pool.query(
      "SELECT user_id FROM job_reports r JOIN jobs j ON j.id = r.job_id WHERE j.slug = $1",
      [slug],
    );
    expect(rows).toEqual([{ user_id: null }]);
  });
  it("is removed with its job", async () => {
    const u = await member();
    const slug = await job();
    await reportJob(u, slug, "fee");
    await pool.query("DELETE FROM jobs WHERE slug = $1", [slug]);
    const { rows } = await pool.query(
      "SELECT 1 FROM job_reports WHERE job_id NOT IN (SELECT id FROM jobs)",
    );
    expect(rows).toEqual([]);
  });
});

describe("POST /api/jobs/[slug]/report", () => {
  it("is for signed-in members only", async () => {
    signedIn = null;
    expect((await post("any-slug", { reason: "fee" })).status).toBe(401);
  });
  it("answers 400 for a missing or unknown reason, 404 for a bad or unknown job, 200 once saved", async () => {
    const u = await member();
    signedIn = u;
    const slug = await job();
    expect((await post(slug, {})).status).toBe(400);
    expect((await post(slug, { reason: "scam" })).status).toBe(400);
    expect((await post("Bad Slug!", { reason: "fee" })).status).toBe(404);
    expect((await post("no-such-job", { reason: "fee" })).status).toBe(404);
    expect((await post(slug, { reason: "fee" })).status).toBe(200);
    expect((await post(slug, { reason: "fee" })).status).toBe(200); // a repeat looks the same to the member
  });
  it("stops a member who reports too much, with an answer in words", async () => {
    const u = await member();
    signedIn = u;
    let last = 200;
    for (let i = 0; i < 12; i++)
      last = (await post(await job(), { reason: "other" })).status;
    expect(last).toBe(429);
  });
});

describe("what a report does and does not touch", () => {
  it("leaves the job exactly as it was", async () => {
    const u = await member();
    const slug = await job();
    const before = await pool.query(
      "SELECT status, hidden_reason, expires_at FROM jobs WHERE slug = $1",
      [slug],
    );
    for (const r of REPORT_REASONS) await reportJob(await member(), slug, r);
    await reportJob(u, slug, "fee");
    expect(
      (
        await pool.query(
          "SELECT status, hidden_reason, expires_at FROM jobs WHERE slug = $1",
          [slug],
        )
      ).rows,
    ).toEqual(before.rows);
  });
  it("is answered 404 by the route for a hidden job", async () => {
    signedIn = await member();
    expect((await post(await job("hidden"), { reason: "fee" })).status).toBe(
      404,
    );
  });
  it("shows no Report link to a visitor", () => {
    sessionStatus = "unauthenticated";
    const h = renderToStaticMarkup(
      <JobActions
        slug="a-job"
        title="Role"
        country="IN"
        company="Acme"
        applyUrl="https://e.com"
        applyLabel="Apply on Acme"
      />,
    );
    expect(h).not.toContain("Report this job");
    sessionStatus = "loading";
    expect(
      renderToStaticMarkup(
        <JobActions
          slug="a-job"
          title="Role"
          country="IN"
          company="Acme"
          applyUrl="https://e.com"
          applyLabel="Apply on Acme"
        />,
      ),
    ).not.toContain("Report this job");
  });
  it("is in the member's data download, and a delete clears the link to the member but keeps the report", async () => {
    const u = await member();
    const slug = await job();
    await reportJob(u, slug, "messaging");
    const out = await exportJobData(u);
    expect(out!.jobReports).toEqual([
      expect.objectContaining({
        reason: "messaging",
        jobPage: `/jobs/${slug}`,
        company: "Acme",
      }),
    ]);
    const res = await deleteAllJobData(u);
    expect(res!.jobReports).toBe(1);
    expect((await exportJobData(u))!.jobReports).toEqual([]);
    const row = (await reportedJobs(500)).find((r) => r.slug === slug)!;
    expect(row.total).toBe(1);
  });
  it("shows the admin counts and reasons but no member id or email", async () => {
    const u = await member();
    const slug = await job();
    await reportJob(u, slug, "fake");
    vi.resetModules();
    process.env.ADMIN_EMAIL = "boss@example.com";
    vi.doMock("@/lib/auth", () => ({
      auth: async () => ({ user: { id: "admin1", email: "boss@example.com" } }),
    }));
    vi.doMock("@/components/AdminSidebar", () => ({
      AdminSidebar: () => null,
    }));
    const { default: Page } = await import("@/app/admin/jobs/page");
    const h = renderToStaticMarkup(await Page());
    expect(h).toContain("Reported by members");
    expect(h).toContain("Looks fake or misleading: 1");
    expect(h).not.toContain(u);
    expect(h).not.toContain("@example.com");
  });
});

describe("admin: hide, restore and the scam warning", () => {
  beforeAll(() => {
    // The test above swaps the session for an admin one; put the member-controlled one back.
    vi.resetModules();
    vi.doMock("@/lib/auth", () => ({
      auth: async () =>
        signedIn
          ? { user: { id: signedIn, email: adminEmail ?? undefined } }
          : null,
    }));
  });
  const adminPost = async (slug: string, body: unknown) => {
    const { POST } = await import("@/app/api/admin/jobs/[slug]/route");
    return POST(
      new Request("http://x/api", {
        method: "POST",
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ slug }) },
    );
  };
  const state = async (slug: string) =>
    (
      await pool.query(
        "SELECT status, hidden_reason, (scam_warning_at IS NOT NULL) AS warned FROM jobs WHERE slug = $1",
        [slug],
      )
    ).rows[0];

  it("is for the admin only", async () => {
    process.env.ADMIN_EMAIL = "boss@example.com";
    const slug = await job();
    signedIn = null;
    expect((await adminPost(slug, { action: "hide" })).status).toBe(401);
    signedIn = await member();
    adminEmail = "someone@example.com";
    expect((await adminPost(slug, { action: "hide" })).status).toBe(401);
    expect((await state(slug)).status).toBe("active");
  });
  it("hides, restores and warns, says so when nothing changed, and writes each change to the audit log", async () => {
    process.env.ADMIN_EMAIL = "boss@example.com";
    const admin = await member();
    signedIn = admin;
    adminEmail = "boss@example.com";
    const slug = await job();
    expect((await adminPost(slug, { action: "warn" })).status).toBe(200);
    expect((await state(slug)).warned).toBe(true);
    expect((await adminPost(slug, { action: "warn" })).status).toBe(409); // already on
    expect((await adminPost(slug, { action: "hide" })).status).toBe(200);
    expect(await state(slug)).toMatchObject({
      status: "hidden",
      hidden_reason: "admin",
    });
    expect((await adminPost(slug, { action: "restore" })).status).toBe(200);
    expect(await state(slug)).toMatchObject({
      status: "active",
      hidden_reason: null,
    });
    expect((await adminPost(slug, { action: "unwarn" })).status).toBe(200);
    expect((await state(slug)).warned).toBe(false);
    const log = await pool.query(
      "SELECT action FROM admin_audit_log WHERE admin_user_id = $1 AND detail = $2 ORDER BY created_at",
      [admin, slug],
    );
    expect(log.rows.map((r) => r.action)).toEqual([
      "job_scam_warning_on",
      "job_hidden",
      "job_restored",
      "job_scam_warning_off",
    ]);
    const { revalidatePath } = await import("next/cache");
    expect(revalidatePath).toHaveBeenCalledWith(`/jobs/${slug}`);
  });
  it("rejects an unknown action or a bad address", async () => {
    process.env.ADMIN_EMAIL = "boss@example.com";
    signedIn = await member();
    adminEmail = "boss@example.com";
    expect((await adminPost(await job(), { action: "delete" })).status).toBe(
      400,
    );
    expect(
      (await adminPost(await job(), { action: "hide", extra: 1 })).status,
    ).toBe(400);
    expect((await adminPost("Bad Slug!", { action: "hide" })).status).toBe(404);
  });
  it("restores only a job an admin hid, never one the ingest hid as a scam", async () => {
    const slug = await job();
    await pool.query(
      "UPDATE jobs SET status = 'hidden', hidden_reason = 'scam' WHERE slug = $1",
      [slug],
    );
    expect(await setJobHidden(slug, false)).toBe(false);
    expect((await state(slug)).status).toBe("hidden");
    expect(await setJobWarning("no-such-job", true)).toBe(false);
  });
  it("hides only an active job, so Restore can never make a removed or expired job live", async () => {
    for (const status of ["removed", "expired"]) {
      const slug = await job();
      await pool.query("UPDATE jobs SET status = $2 WHERE slug = $1", [
        slug,
        status,
      ]);
      expect(await setJobHidden(slug, true)).toBe(false);
      expect((await state(slug)).status).toBe(status);
    }
  });
  it("lets a member report from the banner link: the sign-in continuation knows the action", () => {
    expect(jobContinue("a-job", "report")).toBe("job:a-job:report");
    expect(parseJobContinue("job:a-job:report")).toEqual({
      slug: "a-job",
      action: "report",
    });
    expect(afterSignIn("job:a-job:report")).toBe("/jobs/a-job?action=report");
  });
  it("shows the hide and warning buttons that fit the job's state", async () => {
    const { JobReportActions } =
      await import("@/components/admin/JobReportActions");
    const h = (status: string, warned: boolean) =>
      renderToStaticMarkup(
        <JobReportActions
          slug="a-job"
          status={status}
          hiddenReason={status === "hidden" ? "admin" : null}
          warned={warned}
        />,
      );
    expect(h("active", false)).toContain("Hide job");
    expect(h("active", false)).toContain("Show scam warning");
    expect(h("hidden", false)).toContain("Restore job");
    expect(h("hidden", false)).not.toContain("Hide job");
    expect(h("active", true)).toContain("Remove warning");
    const scam = renderToStaticMarkup(
      <JobReportActions
        slug="a-job"
        status="hidden"
        hiddenReason="scam"
        warned={false}
      />,
    );
    expect(scam).toContain("Hidden by the scam filter");
    expect(scam).not.toContain("Restore job");
    expect(h("expired", false)).not.toContain("Hide job");
  });
});

describe("migration 0018", () => {
  it("is new, after 0017, and a nullable column only, safe to run twice", async () => {
    const { MIGRATIONS } = await import("@/lib/migrations");
    const ids = MIGRATIONS.map((x) => x.id);
    expect(ids.indexOf("0018_job_scam_warning")).toBe(
      ids.indexOf("0017_job_reports") + 1,
    );
    const sql = MIGRATIONS.find((x) => x.id === "0018_job_scam_warning")!.sql;
    expect(sql).toMatch(
      /ADD COLUMN IF NOT EXISTS scam_warning_at TIMESTAMPTZ;/,
    );
    expect(sql).not.toMatch(/NOT NULL|DROP |DELETE FROM|UPDATE /i);
    await pool.query(sql);
    await pool.query(sql);
  });
});

describe("migration 0017", () => {
  it("is new, after 0016, and a table only, safe to run twice", async () => {
    const { MIGRATIONS } = await import("@/lib/migrations");
    const ids = MIGRATIONS.map((x) => x.id);
    expect(ids.indexOf("0017_job_reports")).toBe(
      ids.indexOf("0016_job_type") + 1,
    );
    const sql = MIGRATIONS.find((x) => x.id === "0017_job_reports")!.sql;
    expect(sql).not.toMatch(/DROP |DELETE FROM|UPDATE |ALTER TABLE jobs/i);
    await pool.query(sql);
    await pool.query(sql);
  });
});
