import { markIncomplete, type RawJob, type SourceReader } from "../types";
import { inferCountry } from "../places";
import { arr, obj, str } from "./util";

const MAX_PAGES = 3;

/** https://www.arbeitnow.com/api/job-board-api: free, mostly Germany and Europe. Credit and link back are required. */
export const arbeitnow: SourceReader = async (_b, get) => {
  const jobs: RawJob[] = [];
  let next: string | null = "https://www.arbeitnow.com/api/job-board-api";
  for (let page = 0; next && page < MAX_PAGES; page++) {
    const data = obj(await get(next));
    for (const o of arr(data.data).map(obj)) {
      const place = str(o.location) || null;
      jobs.push({
        sourceJobId: str(o.slug),
        companyName: str(o.company_name),
        title: str(o.title),
        locationText: place,
        countryCode: inferCountry(place),
        remote: o.remote === true,
        description: str(o.description),
        applyUrl: str(o.url),
      });
    }
    const link = str(obj(data.links).next);
    next = link.startsWith("https://www.arbeitnow.com/") ? link : null; // never follow a link to another host
  }
  return markIncomplete(jobs, next !== null);
};
