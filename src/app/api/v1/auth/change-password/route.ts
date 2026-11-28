export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { z } from "zod";
import { ok, route } from "@/server/http";
import { requireUser } from "@/server/auth/guard";
import { changePassword, setRefreshCookie } from "@/server/auth/service";
import { body } from "@/server/validate";

const schema = z.object({
  currentPassword: z.string({ required_error: "Current password is required" }).min(1, "Current password is required").max(72),
  newPassword: z.string({ required_error: "New password is required" }).min(10, "Use at least 10 characters").max(72, "Use at least 10 characters"),
});

export const POST = route(async (req) => {
  const user = await requireUser(req);
  const b = await body(req, schema);
  const fresh = await changePassword(user.id, b.currentPassword, b.newPassword);
  return ok(null, 200, { "Set-Cookie": setRefreshCookie(fresh.refreshToken) });
});
