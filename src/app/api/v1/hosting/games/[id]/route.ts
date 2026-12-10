export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { intParam, ok, route } from "@/server/http";
import { requireUser } from "@/server/auth/guard";
import { getHostedForHost } from "@/server/hosting";

/** One of the caller's own hosted games (used by the payment page). */
export const GET = route(async (req, { params }: { params: { id: string } }) => {
  const user = await requireUser(req);
  return ok(await getHostedForHost(user.id, intParam(params.id)));
});
