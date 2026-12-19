import type { SourceReader } from "../types";
import { inferCountry, inferRemote } from "../places";
import { arr, obj, str, titleCase } from "./util";

/** https://developers.greenhouse.io/job-board.html: one call returns the whole board, descriptions included. */
export const greenhouse: SourceReader = async (b, get) => {
  const data = obj(await get(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(b.board)}/jobs?content=true`));
  return arr(data.jobs).map((j) => {
    const o = obj(j);
    const place = str(obj(o.location).name) || null;
    return {
      sourceJobId: str(o.id),
      companyName: str(o.company_name) || b.company || titleCase(b.board),
      title: str(o.title),
      locationText: place,
      countryCode: inferCountry(place),
      remote: inferRemote(place),
      description: str(o.content), // HTML, entity-escaped; htmlToText handles both
      applyUrl: str(o.absolute_url),
    };
  });
};
