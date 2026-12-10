export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, route, uuidParam } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { refundTransaction } from "@/server/admin/write";

export const POST = route(async (req, { params }: { params: { id: string } }) => {
  const admin = await requireAdmin(req);
  return ok(await refundTransaction(admin.id, uuidParam(params.id)));
});
