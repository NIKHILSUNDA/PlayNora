export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { intParam, ok, route } from "@/server/http";
import { requireUser } from "@/server/auth/guard";
import { joinSchema, joinSession } from "@/server/sessions";
import { body } from "@/server/validate";

export const POST = route(async (req, { params }: { params: { id: string } }) => {
  const user = await requireUser(req);
  const input = await body(req, joinSchema);
  return ok(await joinSession(user.id, intParam(params.id), input, req.headers.get("idempotency-key")), 201);
});
