export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { intParam, ok, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { cancelSession } from "@/server/sessions";

export const POST = route(async (req, { params }: { params: { id: string } }) => {
  const admin = await requireAdmin(req);
  await cancelSession(intParam(params.id), admin.id);
  return ok(null);
});
