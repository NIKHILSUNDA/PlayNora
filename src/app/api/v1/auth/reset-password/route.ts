export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { z } from "zod";
import { ok, route } from "@/server/http";
import { rateLimit } from "@/server/auth/ratelimit";
import { resetPassword } from "@/server/auth/service";
import { body, newPasswordField } from "@/server/validate";

const schema = z.object({ token: z.string({ required_error: "Reset token is required" }).min(1, "Reset token is required").max(200), newPassword: newPasswordField });

export const POST = route(async (req) => {
  await rateLimit(req, "register");
  const b = await body(req, schema);
  await resetPassword(b.token, b.newPassword);
  return ok(null);
});
