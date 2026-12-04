import type { MetadataRoute } from "next";
import { absoluteUrl, SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // Private, user-specific, transactional and API routes. /_next/ assets are deliberately NOT blocked.
        disallow: ["/admin", "/api/", "/dashboard", "/login", "/signup", "/book/", "/confirmed"],
      },
    ],
    sitemap: absoluteUrl("/sitemap.xml"),
    host: SITE_URL,
  };
}
