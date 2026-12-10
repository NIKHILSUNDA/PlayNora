export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { intParam, ok, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { sportSchema, updateSport } from "@/server/admin/write";
import { body } from "@/server/validate";

export const PUT = route(async (req, { params }: { params: { id: string } }) => {
  await requireAdmin(req);
  return ok(await updateSport(intParam(params.id), await body(req, sportSchema)));
});
