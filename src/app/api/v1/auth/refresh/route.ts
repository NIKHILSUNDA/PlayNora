export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { errorResponse, ok, readCookie, route } from "@/server/http";
import { REFRESH_COOKIE } from "@/server/env";
import { rateLimit } from "@/server/auth/ratelimit";
import { clearRefreshCookie, refresh, setRefreshCookie } from "@/server/auth/service";

export const POST = route(async (req) => {
  await rateLimit(req, "refresh");
  try {
    const s = await refresh(readCookie(req, REFRESH_COOKIE));
    return ok(s.body, 200, { "Set-Cookie": setRefreshCookie(s.refreshToken) });
  } catch (e) {
    const res = errorResponse(e);
    res.headers.append("Set-Cookie", clearRefreshCookie());
    return res;
  }
});
