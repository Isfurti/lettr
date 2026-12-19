import { markIncomplete, type SourceReader } from "../types";
import { inferCountry } from "../places";
import { annualise, arr, num, obj, str } from "./util";

/** https://jobicy.com/jobs-rss-feed: remote jobs. Their terms require a link back, so the apply link is their listing. */
export const jobicy: SourceReader = async (_b, get) => {
  const data = obj(await get("https://jobicy.com/api/v2/remote-jobs?count=100"));
  const list = arr(data.jobs).map(obj);
  const jobs = list
    .map((o) => {
      const geo = str(o.jobGeo) || null;
      const period = str(o.salaryPeriod).toLowerCase();
      return {
        sourceJobId: str(o.id),
        companyName: str(o.companyName),
        title: str(o.jobTitle),
        locationText: geo ?? "Remote",
        countryCode: inferCountry(geo),
        remote: true,
        salaryMin: annualise(num(o.salaryMin), period),
        salaryMax: annualise(num(o.salaryMax), period),
        currency: str(o.salaryCurrency) || null,
        description: str(o.jobDescription) || str(o.jobExcerpt),
        applyUrl: str(o.url),
      };
    });
  // Asked for 100: a full answer may have more behind it.
  return markIncomplete(jobs, list.length >= 100);
};
