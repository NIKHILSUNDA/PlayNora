export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { intParam, ok, route } from "@/server/http";
import { requireUser } from "@/server/auth/guard";
import { cancelOwnHosted } from "@/server/hosting";

/** The host withdraws a request that is not paid yet. */
export const POST = route(async (req, { params }: { params: { id: string } }) => {
  const user = await requireUser(req);
  return ok(await cancelOwnHosted(user.id, intParam(params.id)));
});
