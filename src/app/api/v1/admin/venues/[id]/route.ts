export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { intParam, ok, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { deleteVenue, updateVenue, venueSchema } from "@/server/admin/write";
import { body } from "@/server/validate";

export const PUT = route(async (req, { params }: { params: { id: string } }) => {
  const admin = await requireAdmin(req);
  return ok(await updateVenue(admin.id, intParam(params.id), await body(req, venueSchema)));
});
export const DELETE = route(async (req, { params }: { params: { id: string } }) => {
  const admin = await requireAdmin(req);
  await deleteVenue(admin.id, intParam(params.id));
  return ok(null);
});
