/** Central place for configuration; everything comes from Vercel environment variables. */
export const TIMEZONE = "Asia/Kolkata";
export const HOLD_MINUTES = 10;
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const REFRESH_TOKEN_TTL_SECONDS = 14 * 24 * 3600;
export const REFRESH_COOKIE = "pn_refresh";
export const REFRESH_COOKIE_PATH = "/api/v1/auth";
export const BCRYPT_ROUNDS = 12;

export const RATE_LIMITS = { login: 10, register: 5, refresh: 30, payment: 20 } as const;

export function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}
export const optional = (name: string) => process.env[name] ?? "";

export const siteUrl = () => (optional("NEXT_PUBLIC_SITE_URL") || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000")).replace(/\/+$/, "");
export const jwtSecret = () => {
  const s = required("JWT_SECRET");
  if (s.length < 32) throw new Error("JWT_SECRET must be at least 32 characters");
  return new TextEncoder().encode(s);
};
