export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { z } from "zod";
import { ok, route } from "@/server/http";
import { rateLimit } from "@/server/auth/ratelimit";
import { login, setRefreshCookie } from "@/server/auth/service";
import { body, emailField } from "@/server/validate";

const schema = z.object({ email: emailField, password: z.string({ required_error: "Password is required" }).min(1, "Password is required").max(72) });

export const POST = route(async (req) => {
  await rateLimit(req, "login");
  const s = await login(await body(req, schema));
  return ok(s.body, 200, { "Set-Cookie": setRefreshCookie(s.refreshToken) });
});
