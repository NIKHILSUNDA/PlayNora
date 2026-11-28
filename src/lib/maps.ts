/** Pulls coordinates out of a pasted Google Maps link. Short links (maps.app.goo.gl) can't be resolved in the browser. */
export function parseMapsLink(raw: string): { lat: number; lng: number } | null {
  const url = raw.trim();
  const patterns = [
    /@(-?\d{1,3}\.\d+),\s*(-?\d{1,3}\.\d+)/,
    /!3d(-?\d{1,3}\.\d+)!4d(-?\d{1,3}\.\d+)/,
    /[?&](?:q|query|ll|destination|center)=(-?\d{1,3}\.\d+)(?:,|%2C)\s*(-?\d{1,3}\.\d+)/i,
  ];
  for (const p of patterns) {
    const m = url.match(p);
    if (m) {
      const lat = Number(m[1]), lng = Number(m[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
    }
  }
  return null;
}

const MAP_HOSTS = ["google.com", "www.google.com", "maps.google.com", "google.co.in", "www.google.co.in", "maps.app.goo.gl", "goo.gl"];
/** Only https links to Google Maps are accepted (the link is rendered as an <a href> on the public site). */
export function isMapsUrl(u: string): boolean {
  if (u.length > 500) return false;
  try {
    const x = new URL(u);
    return x.protocol === "https:" && MAP_HOSTS.includes(x.hostname);
  } catch { return false; }
}
