export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, route, uuidParam } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { setUserStatus, statusSchema } from "@/server/admin/write";
import { body } from "@/server/validate";

export const PATCH = route(async (req, { params }: { params: { id: string } }) => {
  const admin = await requireAdmin(req);
  return ok(await setUserStatus(admin.id, uuidParam(params.id), (await body(req, statusSchema)).status));
});
