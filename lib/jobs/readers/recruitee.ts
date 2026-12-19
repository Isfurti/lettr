import type { SourceReader } from "../types";
import { inferCountry, inferRemote } from "../places";
import { annualise, arr, num, obj, str, titleCase } from "./util";

/** https://api.recruitee.com/docs: the public careers-site offers of one company, no key. */
export const recruitee: SourceReader = async (b, get) => {
  const data = obj(await get(`https://${encodeURIComponent(b.board)}.recruitee.com/api/offers/`));
  return arr(data.offers)
    .map(obj)
    .filter((o) => !o.status || str(o.status) === "published")
    .map((o) => {
      const place = str(o.location) || [str(o.city), str(o.country)].filter(Boolean).join(", ") || null;
      const cc = str(o.country_code);
      const sal = obj(o.salary);
      const period = str(sal.period).toLowerCase();
      return {
        sourceJobId: str(o.id),
        companyName: str(o.company_name) || b.company || titleCase(b.board),
        title: str(o.title),
        locationText: place,
        countryCode: /^[A-Za-z]{2}$/.test(cc) ? cc.toUpperCase() : inferCountry(place),
        remote: o.remote === true || inferRemote(place),
        salaryMin: annualise(num(sal.min), period),
        salaryMax: annualise(num(sal.max), period),
        currency: str(sal.currency) || null,
        description: [str(o.description), str(o.requirements)].filter(Boolean).join("\n\n"),
        applyUrl: str(o.careers_url) || str(o.careers_apply_url),
      };
    });
};
