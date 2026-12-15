import type { SourceReader } from "../types";
import { inferCountry, inferRemote } from "../places";
import { arr, obj, str, titleCase } from "./util";

/** Workable's public account widget: the board's jobs with details, no key. */
export const workable: SourceReader = async (b, get) => {
  const data = obj(await get(`https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(b.board)}?details=true`));
  const company = str(data.name) || b.company || titleCase(b.board);
  return arr(data.jobs)
    .map(obj)
    .map((o) => {
      const place = [str(o.city), str(o.state), str(o.country)].filter(Boolean).join(", ") || null;
      const loc0 = obj(arr(o.locations)[0]);
      const cc = str(loc0.countryCode);
      return {
        sourceJobId: str(o.shortcode) || str(o.code),
        companyName: company,
        title: str(o.title),
        locationText: place,
        countryCode: /^[A-Za-z]{2}$/.test(cc) ? cc.toUpperCase() : inferCountry(place),
        remote: o.telecommuting === true || inferRemote(place),
        description: str(o.description),
        applyUrl: str(o.url) || str(o.shortlink) || str(o.application_url),
      };
    });
};
