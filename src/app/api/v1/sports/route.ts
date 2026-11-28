export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, qparams, route } from "@/server/http";
import { authenticate, requireAdmin } from "@/server/auth/guard";
import { createSport, listSports, sportSchema } from "@/server/admin/write";
import { body } from "@/server/validate";

/** GET is public (active sports only); includeInactive=true is honoured for ADMIN only. */
export const GET = route(async (req) => {
  const wantsAll = qparams(req).get("includeInactive") === "true";
  const user = wantsAll ? await authenticate(req) : null;
  return ok(await listSports(wantsAll && user?.role === "ADMIN"));
});

export const POST = route(async (req) => {
  await requireAdmin(req);
  return ok(await createSport(await body(req, sportSchema)), 201);
});
