/** Jobs per sitemap file: the limit Google sets. */
export const SITEMAP_CHUNK = 50_000;
/** How many sitemap files exist. Fixed, so a build never needs the database; 4 files hold 200,000 jobs. */
export const SITEMAP_FILES = 4;
