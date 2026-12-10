import type { Metadata } from "next";
import { absoluteUrl, SITE_NAME } from "./site";

/** Social-share image used when a page has no image of its own. */
export const DEFAULT_OG_IMAGE = "/images/hero.jpg";

/**
 * Metadata for a public, indexable page: title, description, a SELF-REFERENCING canonical (`path` is the page's own
 * path, never "/" for another page) plus Open Graph / Twitter tags that keep the default share image.
 *
 * Why this exists: a page that sets its own `openGraph` replaces the layout's whole `openGraph` object in Next.js, which
 * silently drops og:image. Building every page's metadata here keeps canonical, og:url and the image consistent.
 * `path` is resolved against `metadataBase` (https://playnora.co.in), so it must be a site-relative path without query.
 */
export function pageMetadata({ title, description, path }: { title: string; description: string; path: string }): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website", siteName: SITE_NAME, locale: "en_IN", title, description, url: path,
      images: [{ url: DEFAULT_OG_IMAGE, alt: SITE_NAME }],
    },
    twitter: { card: "summary_large_image", title, description, images: [DEFAULT_OG_IMAGE] },
  };
}

/** Absolute https URL for a site-relative or already-absolute image (JSON-LD is not resolved against metadataBase). */
export function absoluteImage(src: string | null | undefined): string | undefined {
  if (!src) return undefined;
  return /^https?:\/\//i.test(src) ? src : absoluteUrl(src);
}

/** Collapses whitespace and cuts at a word boundary so meta descriptions never end mid-word. */
export function summarise(text: string, max = 155): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const at = cut.lastIndexOf(" ");
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,.;:–-]+$/, "")}…`;
}
