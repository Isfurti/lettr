import { markIncomplete, type RawJob, type SourceReader } from "../types";
import { inferCountry, inferRemote } from "../places";
import { arr, num, obj, str, titleCase } from "./util";

const PAGE = 100;
const MAX_PAGES = 5;
/** The list has no descriptions; each needs its own call. Only this many get one per run, a different set each day. */
export const DETAIL_CAP = 25;

function sectionsText(detail: unknown): string {
  const sections = obj(obj(obj(detail).jobAd).sections);
  return ["companyDescription", "jobDescription", "qualifications", "additionalInformation"]
    .map((k) => str(obj(sections[k]).text))
    .filter(Boolean)
    .join("\n\n");
}

/** https://developers.smartrecruiters.com/docs/posting-api (public postings, no key). */
export const smartrecruiters: SourceReader = async (b, get) => {
  const base = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(b.board)}/postings`;
  const items: Record<string, unknown>[] = [];
  let total = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const data = obj(await get(`${base}?limit=${PAGE}&offset=${page * PAGE}`));
    const content = arr(data.content).map(obj);
    items.push(...content);
    total = num(data.totalFound) ?? 0;
    if (content.length < PAGE || items.length >= total) break;
  }
  const jobs: RawJob[] = [];
  // Details are capped per run, so the window moves one step a day and every job gets a turn.
  const start = items.length ? (Math.floor(Date.now() / 86_400_000) * DETAIL_CAP) % items.length : 0;
  const wantsDetail = (i: number) => (i - start + items.length) % items.length < DETAIL_CAP;
  for (let i = 0; i < items.length; i++) {
    const o = items[i];
    const id = str(o.id);
    const loc = obj(o.location);
    const place = str(loc.fullLocation) || [str(loc.city), str(loc.region), str(loc.country).toUpperCase()].filter(Boolean).join(", ") || null;
    let description = "";
    let applyUrl = `https://jobs.smartrecruiters.com/${encodeURIComponent(b.board)}/${encodeURIComponent(id)}`;
    if (wantsDetail(i)) {
      try {
        const detail = await get(`${base}/${encodeURIComponent(id)}`);
        description = sectionsText(detail);
        applyUrl = str(obj(detail).postingUrl) || applyUrl;
      } catch {
        // A job without its detail is still listed, just without a description this run.
      }
    }
    const cc = str(loc.country);
    jobs.push({
      sourceJobId: id,
      companyName: str(obj(o.company).name) || b.company || titleCase(b.board),
      title: str(o.name),
      locationText: place,
      countryCode: /^[A-Za-z]{2}$/.test(cc) ? cc.toUpperCase() : inferCountry(place),
      remote: loc.remote === true || inferRemote(place),
      description: description || null,
      applyUrl,
    });
  }
  return markIncomplete(jobs, items.length < total);
};
