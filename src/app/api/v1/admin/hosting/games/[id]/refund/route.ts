export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { intParam, ok, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { refundHosted } from "@/server/hosting";

/** Refunds every payment on the game that is waiting for a refund (host and players). */
export const POST = route(async (req, { params }: { params: { id: string } }) => {
  await requireAdmin(req);
  return ok(await refundHosted(intParam(params.id)));
});
