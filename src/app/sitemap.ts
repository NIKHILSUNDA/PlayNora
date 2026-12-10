import type { MetadataRoute } from "next";
import { rows } from "@/server/db";
import { absoluteUrl } from "@/lib/site";

// Venues are admin-managed and change at any time: build the sitemap per request rather than freezing it at build time.
export const dynamic = "force-dynamic";

/**
 * Public, indexable, non-personalised pages. Keep in sync with robots.ts and the pages' own metadata.
 * Deliberately absent: /hosting/pay/* (private payment page), /login (noindex), /signup (308 redirect), /dashboard, /book/*, /confirmed, /admin/*, /api/*, and
 * /venues?sport=… (canonicalised to /venues). Static pages carry no lastmod: their last real change is not tracked, and an
 * invented date (e.g. "now" on every request) would teach Google to ignore lastmod.
 */
const STATIC_ROUTES: { path: string; changeFrequency: "daily" | "weekly" | "monthly"; priority: number }[] = [
  { path: "/", changeFrequency: "weekly", priority: 1 },
  { path: "/venues", changeFrequency: "daily", priority: 0.9 },
  { path: "/games", changeFrequency: "daily", priority: 0.8 },
  { path: "/hosting", changeFrequency: "daily", priority: 0.7 },
  { path: "/play", changeFrequency: "monthly", priority: 0.7 },
  { path: "/community", changeFrequency: "monthly", priority: 0.6 },
  { path: "/faq", changeFrequency: "monthly", priority: 0.5 },
];

const toDate = (v: Date | string | null | undefined): Date | undefined => {
  if (!v) return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d;
};

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  let venues: { id: number; updated_at: Date | string | null }[] = [];
  try {
    // Same visibility rule as venueDetail() in src/server/venues.ts: only ACTIVE venues have a public /venues/[id] page.
    // venues.updated_at is bumped by every admin edit and status change of the venue row.
    venues = await rows<{ id: number; updated_at: Date | string | null }>("select id, updated_at from venues where status = 'ACTIVE' order by id asc");
  } catch (e) {
    // Never fail the whole sitemap because the DB is briefly unreachable; static pages are still valid.
    console.error("sitemap: could not load venues", e);
  }

  // The venue listing page changes whenever one of its venues does, so its lastmod is the newest venue change (omitted when unknown).
  const listingLastMod = venues.map((v) => toDate(v.updated_at)).filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0];

  const entries: MetadataRoute.Sitemap = STATIC_ROUTES.map((r) => ({
    url: absoluteUrl(r.path),
    ...(r.path === "/venues" && listingLastMod ? { lastModified: listingLastMod } : {}),
    changeFrequency: r.changeFrequency,
    priority: r.priority,
  }));

  const seen = new Set(entries.map((e) => e.url));
  for (const v of venues) {
    const url = absoluteUrl(`/venues/${v.id}`);
    if (seen.has(url)) continue;
    seen.add(url);
    const lastModified = toDate(v.updated_at);
    entries.push({ url, ...(lastModified ? { lastModified } : {}), changeFrequency: "weekly", priority: 0.8 });
  }
  return entries;
}
