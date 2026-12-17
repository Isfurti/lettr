import { describe, it, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import pool from "@/lib/db";
import { workModeOf, experienceLevelOf } from "@/lib/jobs/classify";
import { normalizeJob } from "@/lib/jobs/normalize";
import { upsertJobs } from "@/lib/jobs-db";

const mode = (title: string, locationText: string | null, remote: boolean, description: string | null = null) => workModeOf({ title, locationText, remote, description });
const exp = (title: string, description: string | null = null) => experienceLevelOf({ title, description });

describe("work mode", () => {
  it("reads hybrid, remote and on-site from the title, place or remote flag", () => {
    expect(mode("Data Analyst", "Pune (Hybrid)", false)).toBe("hybrid");
    expect(mode("Data Analyst - Hybrid", null, false)).toBe("hybrid");
    expect(mode("Data Analyst", "Remote - US", true)).toBe("remote");
    expect(mode("Data Analyst", "Anywhere", true)).toBe("remote");
    expect(mode("Data Analyst", "Remote", false)).toBe("remote");
    expect(mode("Data Analyst", "Pune, on-site", false)).toBe("onsite");
  });
  it("hybrid in the title beats the remote flag", () => {
    expect(mode("Analyst (Hybrid)", "Remote or Pune", true)).toBe("hybrid");
  });
  it("reads a clear statement in the description, and says nothing when the text does not say", () => {
    expect(mode("Analyst", "Pune", false, "This is a hybrid role, three days in the office.")).toBe("hybrid");
    expect(mode("Analyst", "Pune", false, "This is an on-site role in our Pune office.")).toBe("onsite");
    expect(mode("Analyst", "Pune", false, "Remote work is possible for some teams.")).toBeNull();
    expect(mode("Analyst", "Pune", false, "We build data tools.")).toBeNull();
    expect(mode("Analyst", null, false, null)).toBeNull();
  });
});

describe("experience", () => {
  it("internship and fresher come from the title", () => {
    expect(exp("Data Analyst Intern")).toBe("internship");
    expect(exp("Graduate Trainee Engineer")).toBe("fresher");
    expect(exp("Entry Level Analyst")).toBe("fresher");
    expect(exp("Analyst - Freshers")).toBe("fresher");
  });
  it("reads years of experience from the description and uses the smallest figure", () => {
    expect(exp("Analyst", "0-1 years of experience")).toBe("fresher");
    expect(exp("Analyst", "1-3 years of experience in analytics")).toBe("1-3");
    expect(exp("Analyst", "2+ years experience with SQL")).toBe("1-3");
    expect(exp("Analyst", "Minimum 3 years of relevant experience")).toBe("3-5");
    expect(exp("Analyst", "Experience: 4 years in BI")).toBe("3-5");
    expect(exp("Analyst", "5+ years of experience; 8 years preferred")).toBe("5+");
    expect(exp("Analyst", "We have 20 years in the industry and love data.")).toBeNull();
  });
  it("falls back to the seniority word in the title", () => {
    expect(exp("Senior Data Analyst")).toBe("5+");
    expect(exp("Junior Data Analyst")).toBe("1-3");
    expect(exp("Data Analyst")).toBeNull();
  });
  it("a years figure in the text beats the seniority word", () => {
    expect(exp("Senior Analyst", "3 years of experience required")).toBe("3-5");
  });
});

describe("no wrong labels from ordinary wording", () => {
  it("an age, a decimal, a company's age or a skill's years is not the experience asked for", () => {
    expect(exp("Store Associate", "You must be at least 18 years old.")).toBe("1-3"); // only the title says anything
    expect(exp("Analyst", "You must be at least 18 years old.")).toBeNull();
    expect(exp("Analyst", "2.5 years of experience in BI")).toBeNull();
    expect(exp("Analyst", "We bring 25 years of industry experience to your career.")).toBeNull();
    expect(exp("Senior Engineer", "5+ years of experience in backend work. 1+ year with Kubernetes.")).toBe("5+");
    expect(exp("Senior Engineer", "Minimum 1 year of experience with Docker.")).toBeNull();
  });
  it("lead and staff only count as senior when they name a senior role", () => {
    expect(exp("Lead Generation Executive")).toBeNull();
    expect(exp("Staff Accountant")).toBeNull();
    expect(exp("Staff Nurse")).toBeNull();
    expect(exp("Junior Architect")).toBeNull();
    expect(exp("Staff Software Engineer")).toBe("5+");
    expect(exp("Tech Lead")).toBe("5+");
  });
  it("hybrid cloud, remote sensing and non-remote are not work modes", () => {
    expect(mode("Cloud Engineer", "Pune", false, "You will work in a hybrid cloud environment on AWS.")).toBeNull();
    expect(mode("Data Engineer", "Pune", false, "We use a hybrid model of batch and streaming.")).toBeNull();
    expect(mode("Remote Sensing Analyst", "Austin", false)).toBeNull();
    expect(mode("Analyst", "Non-remote, Austin", false)).toBeNull();
    expect(mode("Analyst", "Austin", false, "There is no need to work from the office.")).toBeNull();
    expect(mode("Analyst", "Austin", false, "We follow a hybrid work model with two office days.")).toBe("hybrid");
  });
});

describe("saved with the job", () => {
  const ids: string[] = [];
  afterAll(async () => {
    await pool.query("DELETE FROM jobs WHERE source = $1", ["greenhouse:classify-test"]);
  });
  it("stores work mode and experience, keeps them when a run has no description, and changes them when the text changes", async () => {
    const sid = randomUUID();
    ids.push(sid);
    const raw = { sourceJobId: sid, companyName: "Cls Co", title: "Data Analyst", locationText: "Pune (Hybrid)", applyUrl: "https://boards.example.com/c", description: "<p>1-3 years of experience with SQL.</p>" };
    const first = normalizeJob(raw, "full")!;
    expect(first.workMode).toBe("hybrid");
    expect(first.experienceLevel).toBe("1-3");
    await upsertJobs("greenhouse:classify-test", [first], new Date());
    const read = async () => (await pool.query("SELECT work_mode, experience_level FROM jobs WHERE source = $1 AND source_job_id = $2", ["greenhouse:classify-test", sid])).rows[0];
    expect(await read()).toEqual({ work_mode: "hybrid", experience_level: "1-3" });

    // A run without the description (title and place only) must not wipe what the description gave.
    const bare = normalizeJob({ ...raw, description: null, locationText: "Pune (Hybrid), India", title: "Senior Data Analyst" }, "full")!;
    expect(bare.experienceLevel).toBe("5+"); // the title alone says senior, but the description said 1-3
    await upsertJobs("greenhouse:classify-test", [bare], new Date());
    expect(await read()).toEqual({ work_mode: "hybrid", experience_level: "1-3" });

    // New text, new values.
    const changed = normalizeJob({ ...raw, description: "<p>5+ years of experience. This is an on-site role.</p>", locationText: "Pune" }, "full")!;
    await upsertJobs("greenhouse:classify-test", [changed], new Date());
    expect(await read()).toEqual({ work_mode: "onsite", experience_level: "5+" });
  });
});
