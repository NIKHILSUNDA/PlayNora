export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { z } from "zod";
import { ok, route } from "@/server/http";
import { rateLimit } from "@/server/auth/ratelimit";
import { register, setRefreshCookie } from "@/server/auth/service";
import { body, emailField, newPasswordField, PHONE_RULE } from "@/server/validate";

const schema = z.object({
  email: emailField, password: newPasswordField,
  fullName: z.string({ required_error: "Name is required" }).trim().min(2, "Name must be 2 to 100 characters").max(100, "Name must be 2 to 100 characters"),
  phone: z.string().regex(PHONE_RULE, "Enter a valid phone number").optional().nullable().or(z.literal("")),
});

export const POST = route(async (req) => {
  await rateLimit(req, "register");
  const s = await register(await body(req, schema));
  return ok(s.body, 201, { "Set-Cookie": setRefreshCookie(s.refreshToken) });
});
