export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { intParam, ok, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { gameSchema, updateSession } from "@/server/sessions";
import { body } from "@/server/validate";

export const PUT = route(async (req, { params }: { params: { id: string } }) => {
  await requireAdmin(req);
  return ok(await updateSession(intParam(params.id), await body(req, gameSchema)));
});
