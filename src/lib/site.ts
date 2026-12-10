/** Canonical production origin used for sitemap, robots, canonicals and Open Graph URLs. */
const PRODUCTION_URL = "https://playnora.co.in";

function normalise(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    return `${u.protocol}//${u.host}`.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

/**
 * NEXT_PUBLIC_SITE_URL wins (it is set to https://playnora.co.in in production). In production builds we never fall back to
 * localhost or *.vercel.app, so a missing/incorrect variable cannot leak a non-canonical host into the sitemap.
 */
export const SITE_URL: string = (() => {
  const configured = normalise(process.env.NEXT_PUBLIC_SITE_URL);
  if (process.env.NODE_ENV !== "production") return configured ?? "http://localhost:3000";
  return configured && !/localhost|127\.0\.0\.1|\.vercel\.app$/i.test(configured) ? configured : PRODUCTION_URL;
})();

export const SITE_NAME = "PlayNora";
export const absoluteUrl = (path = "/") => `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
