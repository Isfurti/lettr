import type { RawJob, SourceReader } from "../types";
import { inferCountry, inferRemote } from "../places";
import { annualise, arr, num, obj, str, titleCase } from "./util";

function periodOf(interval: string): string {
  const i = interval.toLowerCase();
  return i.includes("year") ? "year" : i.includes("month") ? "month" : i.includes("hour") ? "hour" : "";
}

function parse(list: unknown, b: { board: string; company?: string }): RawJob[] {
  return arr(list).map((p) => {
    const o = obj(p);
    const cat = obj(o.categories);
    const place = str(cat.location) || str(arr(cat.allLocations)[0]) || null;
    const sal = obj(o.salaryRange);
    const period = periodOf(str(sal.interval));
    const text = [str(o.descriptionPlain) || str(o.description), ...arr(o.lists).map((l) => `${str(obj(l).text)}\n${str(obj(l).content)}`), str(o.additionalPlain) || str(o.additional)]
      .filter(Boolean)
      .join("\n\n");
    const cc = str(o.country);
    return {
      sourceJobId: str(o.id),
      companyName: b.company || titleCase(b.board),
      title: str(o.text),
      locationText: place,
      countryCode: /^[A-Za-z]{2}$/.test(cc) ? cc.toUpperCase() : inferCountry(place),
      remote: str(o.workplaceType).toLowerCase() === "remote" || inferRemote(place),
      salaryMin: annualise(num(sal.min), period) ,
      salaryMax: annualise(num(sal.max), period),
      currency: str(sal.currency) || null,
      description: text,
      applyUrl: str(o.hostedUrl) || str(o.applyUrl),
    };
  });
}

/** https://github.com/lever/postings-api: a JSON array, global host first, then the EU host. */
export const lever: SourceReader = async (b, get) => {
  const path = `/v0/postings/${encodeURIComponent(b.board)}?mode=json`;
  try {
    return parse(await get(`https://api.lever.co${path}`), b);
  } catch (first) {
    try {
      return parse(await get(`https://api.eu.lever.co${path}`), b);
    } catch {
      throw first;
    }
  }
};
