export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { z } from "zod";
import { ok, route } from "@/server/http";
import { rateLimit } from "@/server/auth/ratelimit";
import { forgotPassword } from "@/server/auth/service";
import { body, emailField } from "@/server/validate";

export const POST = route(async (req) => {
  await rateLimit(req, "register");
  await forgotPassword((await body(req, z.object({ email: emailField }))).email);
  return ok(null);
});
