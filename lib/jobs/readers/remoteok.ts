import type { SourceReader } from "../types";
import { arr, num, obj, str } from "./util";

/**
 * https://remoteok.com/api. Their terms require a link back to the Remote OK listing and
 * naming them as the source, so the apply link is their listing page and the source label
 * is shown on every card. The first array element is a legal notice, not a job.
 */
export const remoteok: SourceReader = async (_b, get) => {
  return arr(await get("https://remoteok.com/api"))
    .map(obj)
    .filter((o) => !("legal" in o) && o.id != null && o.position)
    .map((o) => {
      const min = num(o.salary_min);
      const max = num(o.salary_max);
      const hasPay = (min ?? 0) > 0 || (max ?? 0) > 0;
      return {
        sourceJobId: str(o.id),
        companyName: str(o.company),
        title: str(o.position),
        locationText: str(o.location) || "Remote",
        remote: true,
        salaryMin: hasPay && min ? min : null,
        salaryMax: hasPay && max ? max : null,
        currency: hasPay ? "USD" : null,
        description: str(o.description),
        applyUrl: str(o.url) || str(o.apply_url),
      };
    });
};
