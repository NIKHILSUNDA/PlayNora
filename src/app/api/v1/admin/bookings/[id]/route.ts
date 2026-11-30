export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, route, uuidParam } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { getBooking } from "@/server/admin/query";
import { deleteBooking } from "@/server/admin/write";

export const GET = route(async (req, { params }: { params: { id: string } }) => { await requireAdmin(req); return ok(await getBooking(uuidParam(params.id))); });
export const DELETE = route(async (req, { params }: { params: { id: string } }) => {
  const admin = await requireAdmin(req);
  await deleteBooking(admin.id, uuidParam(params.id));
  return ok(null);
});
