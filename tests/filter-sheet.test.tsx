import { describe, it, expect, vi, afterAll } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { randomUUID } from "node:crypto";
import pool from "@/lib/db";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import {
  FilterSheet,
  SheetBody,
  showLabel,
} from "@/components/jobs/FilterSheet";
import {
  draftCount,
  draftFromParams,
  draftToParams,
} from "@/lib/jobs-filter-model";
import { filtersToQuery, parseFilters } from "@/lib/jobs-search";
import { ingestFeed } from "@/lib/jobs/ingest";

const countries = [
  { code: "IN", label: "India" },
  { code: "US", label: "USA" },
];
const body = (qs: string, cities: string[] = []) =>
  renderToStaticMarkup(
    <SheetBody
      draft={draftFromParams(new URLSearchParams(qs))}
      onChange={() => {}}
      countries={countries}
      cities={cities}
    />,
  );

describe("the phone filter sheet", () => {
  it("shows the India groups the design gives, with the rupee bands only for India", () => {
    const h = body("country=IN&q=analyst", ["Pune", "Mumbai"]);
    for (const t of [
      "Date posted",
      "City",
      "Work mode",
      "Experience",
      "Salary (LPA)",
      "Posted by",
      "Company site",
      "Other sources",
      "Pune",
      "Mumbai",
      "1–3 years",
      "15 and above",
    ]) {
      expect(h).toContain(t);
    }
    expect(h).not.toContain("Job type");
    expect(h).not.toContain("Pay (US$ a year)");
    // No country chosen: no rupee bands, because they mean nothing outside India.
    expect(body("q=analyst")).not.toContain("Salary (LPA)");
  });

  it("shows the USA groups: location, pay range, date, job type and Entry, Mid, Senior", () => {
    const h = body("country=US");
    for (const t of [
      "Location",
      "City or state",
      "Remote only",
      "Minimum salary",
      "Maximum salary",
      "Date posted",
      "Job type",
      "Full-time",
      "Part-time",
      "Contract",
      "Internship",
      "Experience level",
      "Entry level",
      "Mid level",
      "Senior",
    ]) {
      expect(h).toContain(t);
    }
    expect(h).not.toContain("Salary (LPA)");
    expect(h).not.toMatch(/visa/i); // there is no visa data, so no visa filter
  });

  it("marks what is chosen, and Entry is on when any level in it is", () => {
    expect(body("country=US&experience=fresher,internship")).toMatch(
      /checked=""[^>]*\/><span class="font-bold">Entry level/,
    );
    // One of its levels is enough: the group must show it is on so it can be turned off.
    expect(body("country=US&experience=fresher")).toMatch(
      /checked=""[^>]*\/><span class="font-bold">Entry level/,
    );
    expect(body("country=US&experience=mid")).not.toMatch(
      /checked=""[^>]*\/><span class="font-bold">Entry level/,
    );
  });

  it("lets a country or city be taken off, and keeps a hidden filter in the USA view visible", () => {
    expect(body("country=IN&place=Pune", ["Pune", "Mumbai"])).toContain("Any city");
    expect(body("country=IN")).toContain("All countries");
    // The USA design has no Work mode or Posted by; one in the address is shown so it can be removed.
    expect(body("country=US")).not.toContain("Work mode");
    expect(body("country=US&mode=hybrid")).toContain("Work mode");
    expect(body("country=US&by=company")).toContain("Posted by");
    // Only a reversed pay range is put right, and a draft in India carries no USA fields.
    const d = draftFromParams(new URLSearchParams("country=US&payMin=90000&payMax=50000"));
    expect(draftToParams(d).toString()).toBe("country=US&payMin=50000&payMax=90000");
    expect(draftCount(draftFromParams(new URLSearchParams("country=US&experience=fresher,internship,mid")))).toBe(2);
  });

  it("starts closed on a phone with the count of filters on, and has no sheet content until opened", () => {
    const h = renderToStaticMarkup(
      <FilterSheet
        query="q=a&country=US&type=contract&payMin=50000"
        total={12}
        countries={countries}
        cities={[]}
      />,
    );
    expect(h).toContain("Filters (3)");
    expect(h).toContain("lg:hidden");
    expect(h).not.toContain("Show 12 jobs"); // drawn only while the sheet is open
  });

  it("words the button with the count, with no number while it is not known", () => {
    expect(showLabel(1248)).toBe("Show 1,248 jobs");
    expect(showLabel(1)).toBe("Show 1 job");
    expect(showLabel(0)).toBe("Show 0 jobs");
    expect(showLabel(null)).toBe("Show jobs");
  });
});

describe("a draft and the address", () => {
  const cases = [
    "q=analyst&place=Pune&country=IN&experience=fresher%2C5%2B&mode=hybrid&salary=3-6&posted=7&by=company&sort=new",
    "country=US&type=contract%2Cfull-time&payMin=50000&payMax=120000&remote=1&posted=1",
    "q=data",
    "",
  ];
  it.each(cases)("writes the address the search page would write: %s", (qs) => {
    const viaPage = filtersToQuery(
      parseFilters(Object.fromEntries(new URLSearchParams(qs))),
    );
    const viaSheet = draftToParams(
      draftFromParams(new URLSearchParams(qs)),
    ).toString();
    expect(`?${viaSheet}`.replace(/^\?$/, "")).toBe(viaPage);
  });

  it("leaves out pay and job type outside the USA, and rupee bands outside India", () => {
    const d = draftFromParams(
      new URLSearchParams("country=IN&type=contract&payMin=50000&salary=3-6"),
    );
    expect(draftToParams(d).toString()).toBe("country=IN&salary=3-6");
    const u = draftFromParams(
      new URLSearchParams("country=US&salary=3-6&payMin=abc"),
    );
    expect(draftToParams(u).toString()).toBe("country=US");
  });

  it("counts the choices on, treating Remote only and Remote work mode as one", () => {
    expect(
      draftCount(
        draftFromParams(
          new URLSearchParams(
            "country=US&remote=1&mode=remote&type=contract,part-time&payMax=90000",
          ),
        ),
      ),
    ).toBe(1 + 1 + 2 + 1);
    expect(
      draftCount(draftFromParams(new URLSearchParams("q=analyst&sort=new"))),
    ).toBe(0);
  });
});

describe("the count the button shows", () => {
  const source = `greenhouse:t${randomUUID().slice(0, 8)}`;
  afterAll(async () => {
    await pool.query("DELETE FROM jobs WHERE source = $1", [source]);
    await pool.query("DELETE FROM job_source_runs WHERE source = $1", [source]);
    await pool.end();
  });
  it("is the number the search page would show for the same address", async () => {
    const w = `zq${randomUUID().replace(/-/g, "").slice(0, 10)}`;
    await ingestFeed({
      source,
      policy: "full",
      now: new Date(),
      fetchJobs: async () => [
        {
          sourceJobId: "1",
          companyName: "A",
          title: `Contract Software Engineer ${w}`,
          locationText: "Austin, TX",
          countryCode: "US",
          applyUrl: "https://e.com/1",
          description: "Build things.",
          currency: "USD",
          salaryMin: 90_000,
          salaryMax: 110_000,
        },
        {
          sourceJobId: "2",
          companyName: "A",
          title: `${w} Analyst`,
          locationText: "Austin, TX",
          countryCode: "US",
          applyUrl: "https://e.com/2",
          description: "Build things.",
        },
      ],
    });
    const { GET } = await import("@/app/api/jobs/count/route");
    const get = async (qs: string) =>
      (await (
        await GET(
          new Request(`http://x/api/jobs/count?${qs}`, {
            headers: { "x-forwarded-for": "1.2.3.4" },
          }),
        )
      ).json()) as { count: number };
    // Whatever the feed helper did, the route and the search agree.
    const { searchJobs } = await import("@/lib/jobs-search");
    const expected: number[] = [];
    for (const qs of [
      `q=${w}`,
      `q=${w}&country=US&type=contract`,
      `q=${w}&country=US&payMin=50000`,
      `q=${w}&type=bogus`,
      // Job type is a USA filter: left in an address with no country (or India) it does nothing.
      `q=${w}&type=contract`,
      `q=${w}&country=IN&type=contract`,
    ]) {
      const viaRoute = (await get(qs)).count;
      const viaPage = (
        await searchJobs(
          parseFilters(Object.fromEntries(new URLSearchParams(qs))),
        )
      ).total;
      expect(viaRoute).toBe(viaPage);
      expected.push(viaRoute);
    }
    expect(expected).toEqual([2, 1, 1, 2, 2, 0]); // not just two zeros agreeing
  });

  it("is cached for a minute and says nothing about any member", async () => {
    const { GET } = await import("@/app/api/jobs/count/route");
    const r = await GET(
      new Request("http://x/api/jobs/count?q=nothingmatchesthis", {
        headers: { "x-forwarded-for": "5.6.7.8" },
      }),
    );
    expect(r.headers.get("cache-control")).toContain("s-maxage=60");
    expect(Object.keys(await r.json())).toEqual(["count"]);
  });
});
