import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";
import { sitemapSlugs } from "@/lib/jobs-search";
import { SITEMAP_FILES } from "@/lib/jobs/sitemap-config";

// A sitemap file is otherwise built once at deploy time; the feed changes daily, so this one refreshes hourly.
export const revalidate = 3600;

/** /jobs/sitemap/0.xml to 3.xml: up to 50,000 jobs each. The list of files is fixed so a build never needs the database. */
export async function generateSitemaps() {
  return Array.from({ length: SITEMAP_FILES }, (_, id) => ({ id }));
}

export default async function sitemap(props: { id: Promise<string> }): Promise<MetadataRoute.Sitemap> {
  // In Next.js 16 the id arrives as a Promise of text.
  const id = Number(await props.id);
  if (!Number.isInteger(id) || id < 0 || id >= SITEMAP_FILES) return [];
  const base = siteUrl();
  // No lastModified: a date that changes for every job every day would teach Google to ignore it.
  try {
    return (await sitemapSlugs(id)).map((slug) => ({ url: `${base}/jobs/${slug}` }));
  } catch (err) {
    // While building, an unreachable database must not fail the deploy: the file starts empty and fills at the
    // first hourly refresh. At any other time the error is thrown, so the last good copy stays up.
    if (process.env.NEXT_PHASE === "phase-production-build") return [];
    throw err;
  }
}
