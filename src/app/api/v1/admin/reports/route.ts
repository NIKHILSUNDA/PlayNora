export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, qparams, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { report } from "@/server/admin/stats";

export const GET = route(async (req) => {
  await requireAdmin(req);
  const p = qparams(req);
  return ok(await report(p.get("from"), p.get("to")));
});
