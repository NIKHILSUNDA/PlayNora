export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, readCookie, route } from "@/server/http";
import { REFRESH_COOKIE } from "@/server/env";
import { clearRefreshCookie, logout } from "@/server/auth/service";

export const POST = route(async (req) => {
  await logout(readCookie(req, REFRESH_COOKIE), req);
  return ok(null, 200, { "Set-Cookie": clearRefreshCookie() });
});
