import type { MetadataRoute } from "next";
import { absoluteUrl, SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // Private, user-specific, transactional and API routes. /_next/ assets are deliberately NOT blocked.
        // /login and /signup are intentionally crawlable: /login carries "noindex, follow" and /signup is a 308 to it, and
        // Google can only honour a noindex or follow a redirect on a URL it is allowed to fetch.
        disallow: ["/admin", "/api/", "/dashboard", "/book/", "/confirmed", "/hosting/pay/"],
      },
    ],
    sitemap: absoluteUrl("/sitemap.xml"),
    host: SITE_URL,
  };
}
