import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ApplicationRow } from "@/lib/db";
import { ApplicationsBoard } from "@/components/applications/ApplicationsBoard";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const row = (n: number, status: ApplicationRow["status"], extra: Partial<ApplicationRow> = {}) =>
  ({
    id: `a${n}`,
    company: `Company ${n}`,
    role: `Role ${n}`,
    url: null,
    location: "Pune",
    status,
    applied_on: null,
    next_step: null,
    next_step_on: null,
    notes: null,
    job_post: null,
    resume_id: null,
    job_closed: false,
    ...extra,
  }) as unknown as ApplicationRow;

const render = (apps: ApplicationRow[]) =>
  renderToStaticMarkup(<ApplicationsBoard initial={apps} resumes={[]} suggested={[]} hasProfile={false} />);

describe("tracker page, as designed", () => {
  const apps = [
    row(1, "interview", { next_step: "Interview round 2", next_step_on: "2031-12-22" }),
    row(2, "applied"),
    row(3, "applied"),
    row(4, "applied"),
    row(5, "applied"),
    row(6, "saved"),
    row(7, "rejected", { job_closed: true }),
  ];

  it("has the title, the add button and the seven count tiles", () => {
    const html = render(apps);
    expect(html).toContain("Job tracker");
    expect(html).toContain("+ Add a job");
    for (const label of ["Suggested", "Saved", "Applied", "Interview", "Offer", "Rejected", "Expired"]) {
      expect(html).toMatch(new RegExp(`<dt[^>]*>${label}</dt>`));
    }
  });

  it("lists Interview before Applied before Saved, and folds a long stage behind Show all", () => {
    const html = render(apps);
    expect(html.indexOf('aria-label="Interview"')).toBeLessThan(html.indexOf('aria-label="Applied"'));
    expect(html.indexOf('aria-label="Applied"')).toBeLessThan(html.indexOf('aria-label="Saved"'));
    expect(html).toContain("Show all 4");
    expect(html).not.toContain("Company 5");
  });

  it("shows Coming up with a Practise link for an interview, and an Expired badge", () => {
    const html = render(apps);
    expect(html).toContain('aria-label="Coming up"');
    expect(html).toContain('href="/dashboard/interview"');
    expect(html).toContain("Expired</span>");
  });

  it("puts the label before the number in each tile, and names each row's controls", () => {
    const html = render(apps);
    expect(html).toMatch(/<dt[^>]*>Saved<\/dt><dd[^>]*>1<\/dd>/);
    expect(html).toContain("Status for Company 2");
    expect(html).toContain('aria-label="Edit Role 2 at Company 2"');
  });

  it("shows an overdue next step in red even for an interview", () => {
    const html = render([row(1, "interview", { next_step: "Call", next_step_on: "2020-01-01" })]);
    expect(html).toContain("bg-red-50 text-red-700");
  });

  it("keeps the old column board and heavy shadows out", () => {
    const html = render(apps);
    expect(html).not.toContain("grid-cols-5");
    expect(html).not.toMatch(/shadow-\[/);
    expect(html).not.toContain("btn-press");
  });

  it("shows the friendly empty state with no jobs", () => {
    expect(render([])).toContain("Track every job you go for");
  });
});
