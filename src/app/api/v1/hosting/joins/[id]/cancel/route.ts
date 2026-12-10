export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { intParam, ok, route } from "@/server/http";
import { requireUser } from "@/server/auth/guard";
import { cancelOwnJoin } from "@/server/hosting";

/** A player cancels their paid booking (until the notice period before the game); it is refunded automatically. */
export const POST = route(async (req, { params }: { params: { id: string } }) => {
  const user = await requireUser(req);
  return ok(await cancelOwnJoin(user.id, intParam(params.id)));
});
