import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";
import { SITEMAP_FILES } from "@/lib/jobs/sitemap-config";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = siteUrl();

  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/pricing", "/templates", "/jobs", "/support", "/privacy", "/terms", "/login", "/signup"],
      disallow: ["/dashboard", "/home", "/builder", "/admin", "/api", "/verify-email", "/reset-password", "/forgot-password", "/jobs/alerts", "/jobs/*/tailor"],
    },
    sitemap: [
      `${baseUrl}/sitemap.xml`,
      ...Array.from({ length: SITEMAP_FILES }, (_, i) => `${baseUrl}/jobs/sitemap/${i}.xml`),
    ],
  };
}
