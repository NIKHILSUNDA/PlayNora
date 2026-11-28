export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ApiError, intParam, ok, qparams, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { adminListSessions, createSession, createSessionSchema } from "@/server/sessions";
import { body } from "@/server/validate";

export const GET = route(async (req) => {
  await requireAdmin(req);
  const v = qparams(req).get("venueId");
  if (!v) throw new ApiError("BAD_REQUEST", "Malformed or invalid request");
  return ok(await adminListSessions(intParam(v, "venueId")));
});
export const POST = route(async (req) => {
  await requireAdmin(req);
  return ok(await createSession(await body(req, createSessionSchema)), 201);
});
