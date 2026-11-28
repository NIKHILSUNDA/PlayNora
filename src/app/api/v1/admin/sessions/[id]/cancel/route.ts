export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { intParam, ok, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { cancelSession } from "@/server/sessions";

export const POST = route(async (req, { params }: { params: { id: string } }) => {
  await requireAdmin(req);
  await cancelSession(intParam(params.id));
  return ok(null);
});
