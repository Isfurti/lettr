import type { SourceReader } from "../types";
import { inferCountry, inferRemote } from "../places";
import { annualise, arr, num, obj, str, titleCase } from "./util";

/** https://developers.ashbyhq.com/docs/public-job-posting-api: the whole board in one response. The feed has no company name. */
export const ashby: SourceReader = async (b, get) => {
  const data = obj(await get(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(b.board)}?includeCompensation=true`));
  return arr(data.jobs)
    .map(obj)
    .filter((o) => o.isListed !== false)
    .map((o) => {
      const place = str(o.location) || null;
      const addr = obj(obj(o.address).postalAddress);
      const salary = arr(obj(o.compensation).summaryComponents)
        .map(obj)
        .find((c) => str(c.compensationType).toLowerCase() === "salary");
      const interval = str(salary?.interval).toUpperCase();
      const period = interval.includes("YEAR") ? "year" : interval.includes("MONTH") ? "month" : interval.includes("HOUR") ? "hour" : "";
      return {
        sourceJobId: str(o.id),
        companyName: b.company || titleCase(b.board),
        title: str(o.title),
        locationText: place,
        countryCode: inferCountry(str(addr.addressCountry)) ?? inferCountry(place),
        remote: o.isRemote === true || str(o.workplaceType).toLowerCase() === "remote" || inferRemote(place),
        salaryMin: salary ? annualise(num(salary.minValue), period) : null,
        salaryMax: salary ? annualise(num(salary.maxValue), period) : null,
        currency: salary ? str(salary.currencyCode) || null : null,
        description: str(o.descriptionHtml) || str(o.descriptionPlain),
        applyUrl: str(o.jobUrl) || str(o.applyUrl),
      };
    });
};
