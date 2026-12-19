import { markIncomplete, type RawJob, type SourceReader } from "../types";
import { annualise, arr, num, obj, str } from "./util";

const PER_PAGE = 500;
const MAX_PAGES = 5;

/** Both come from the free key from OPM (https://developer.usajobs.gov). */
export function usajobsConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return !!env.USAJOBS_API_KEY && !!env.USAJOBS_EMAIL;
}

/** https://developer.usajobs.gov/api-reference/get-api-search: US federal jobs open to the public, newest first. */
export const usajobs: SourceReader = async (_b, get) => {
  const key = process.env.USAJOBS_API_KEY;
  const email = process.env.USAJOBS_EMAIL;
  if (!key || !email) throw new Error("USAJOBS_API_KEY and USAJOBS_EMAIL are not set");
  const headers = { Host: "data.usajobs.gov", "User-Agent": email, "Authorization-Key": key };
  const jobs: RawJob[] = [];
  let cut = false;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const data = obj(
      await get(`https://data.usajobs.gov/api/search?ResultsPerPage=${PER_PAGE}&Page=${page}&WhoMayApply=public&SortField=opendate&SortDirection=desc`, { headers })
    );
    const items = arr(obj(data.SearchResult).SearchResultItems).map(obj);
    for (const item of items) {
      const d = obj(item.MatchedObjectDescriptor);
      const place = str(obj(arr(d.PositionLocation)[0]).LocationName) || null;
      const pay = obj(arr(d.PositionRemuneration)[0]);
      const rate = str(pay.RateIntervalCode).toLowerCase();
      const period = rate.includes("hour") ? "hour" : rate.includes("month") ? "month" : "year";
      const details = obj(obj(d.UserArea).Details);
      jobs.push({
        sourceJobId: str(item.MatchedObjectId),
        companyName: str(d.OrganizationName) || str(d.DepartmentName),
        title: str(d.PositionTitle),
        locationText: place,
        countryCode: "US",
        remote: /\bremote\b/i.test(`${place ?? ""} ${str(details.RemoteIndicator)} ${str(d.PositionTitle)}`) || str(details.RemoteIndicator).toLowerCase() === "true",
        salaryMin: annualise(num(pay.MinimumRange), period),
        salaryMax: annualise(num(pay.MaximumRange), period),
        currency: "USD",
        description: [str(details.JobSummary), str(d.QualificationSummary)].filter(Boolean).join("\n\n"),
        applyUrl: str(arr(d.ApplyURI)[0]) || str(d.PositionURI),
      });
    }
    if (items.length < PER_PAGE) break;
    if (page === MAX_PAGES) cut = true;
  }
  return markIncomplete(jobs, cut);
};
