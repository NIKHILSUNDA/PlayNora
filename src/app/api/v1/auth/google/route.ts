export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { z } from "zod";
import { ok, route } from "@/server/http";
import { rateLimit } from "@/server/auth/ratelimit";
import { loginWithGoogle, setRefreshCookie } from "@/server/auth/service";
import { body } from "@/server/validate";

const schema = z.object({ accessToken: z.string({ required_error: "Google token is required" }).min(1, "Google token is required").max(4096) });

export const POST = route(async (req) => {
  await rateLimit(req, "login");
  const s = await loginWithGoogle((await body(req, schema)).accessToken);
  return ok(s.body, 200, { "Set-Cookie": setRefreshCookie(s.refreshToken) });
});
