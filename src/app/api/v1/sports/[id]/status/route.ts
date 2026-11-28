export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { intParam, ok, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { setSportStatus, statusSchema } from "@/server/admin/write";
import { body } from "@/server/validate";

export const PATCH = route(async (req, { params }: { params: { id: string } }) => {
  await requireAdmin(req);
  return ok(await setSportStatus(intParam(params.id), (await body(req, statusSchema)).status));
});
