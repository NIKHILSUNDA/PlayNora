import { ApiError } from "../http";
import { optional } from "../env";

export interface GoogleProfile { sub: string; email: string; emailVerified: boolean; name: string }

const TOKENINFO = "https://oauth2.googleapis.com/tokeninfo?access_token=";
const USERINFO = "https://www.googleapis.com/oauth2/v3/userinfo";
const invalid = () => new ApiError("INVALID_CREDENTIALS", "Google sign-in could not be verified. Please try again.");

async function getJson(url: string, bearerToken?: string): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(url, { headers: bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}, signal: AbortSignal.timeout(8000), cache: "no-store" });
  } catch (e) {
    console.warn("Google token check failed:", (e as Error).message);
    throw new ApiError("INTERNAL_ERROR", "Could not reach Google. Please try again.");
  }
  if (res.status !== 200) throw invalid();
  return (await res.json()) as Record<string, unknown>;
}

/**
 * tokeninfo proves the token was issued to OUR client id (a token minted for another app is rejected);
 * userinfo returns the profile.
 */
export async function verifyGoogleAccessToken(accessToken: string): Promise<GoogleProfile> {
  const clientId = optional("GOOGLE_CLIENT_ID") || optional("NEXT_PUBLIC_GOOGLE_CLIENT_ID");
  if (!clientId) throw new ApiError("PAYMENT_GATEWAY_NOT_CONFIGURED", "Google sign-in is not configured on this server");
  if (!accessToken || accessToken.length > 4096) throw invalid();
  const info = await getJson(TOKENINFO + encodeURIComponent(accessToken));
  if (String(info.aud ?? "") !== clientId) throw invalid();
  const user = await getJson(USERINFO, accessToken);
  const sub = String(user.sub ?? "");
  if (!sub || sub !== String(info.sub ?? sub)) throw invalid();
  return { sub, email: String(user.email ?? ""), emailVerified: user.email_verified === true || user.email_verified === "true", name: String(user.name ?? "") };
}
