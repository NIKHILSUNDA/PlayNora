import type { MetadataRoute } from "next";
import { rows } from "@/server/db";
import { absoluteUrl } from "@/lib/site";

// Venues are admin-managed and change at any time: build the sitemap per request rather than freezing it at build time.
export const dynamic = "force-dynamic";

/** Public, indexable, non-personalised pages. Keep in sync with robots.ts and the pages' own metadata. */
const STATIC_ROUTES: { path: string; changeFrequency: "daily" | "weekly" | "monthly"; priority: number }[] = [
  { path: "/", changeFrequency: "weekly", priority: 1 },
  { path: "/venues", changeFrequency: "daily", priority: 0.9 },
  { path: "/games", changeFrequency: "daily", priority: 0.8 },
  { path: "/play", changeFrequency: "monthly", priority: 0.7 },
  { path: "/community", changeFrequency: "monthly", priority: 0.6 },
  { path: "/faq", changeFrequency: "monthly", priority: 0.5 },
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = STATIC_ROUTES.map((r) => ({
    url: absoluteUrl(r.path),
    changeFrequency: r.changeFrequency,
    priority: r.priority,
  }));

  try {
    // Same visibility rule as venueDetail() in src/server/venues.ts: only ACTIVE venues have a public /venues/[id] page.
    const venues = await rows<{ id: number; updated_at: Date | string | null }>(
      "select id, updated_at from venues where status = 'ACTIVE' order by id asc",
    );
    const seen = new Set(entries.map((e) => e.url));
    for (const v of venues) {
      const url = absoluteUrl(`/venues/${v.id}`);
      if (seen.has(url)) continue;
      seen.add(url);
      const lastModified = v.updated_at ? new Date(v.updated_at) : undefined;
      entries.push({
        url,
        ...(lastModified && !Number.isNaN(lastModified.getTime()) ? { lastModified } : {}),
        changeFrequency: "weekly",
        priority: 0.8,
      });
    }
  } catch (e) {
    // Never fail the whole sitemap because the DB is briefly unreachable; static pages are still valid.
    console.error("sitemap: could not load venues", e);
  }
  return entries;
}
