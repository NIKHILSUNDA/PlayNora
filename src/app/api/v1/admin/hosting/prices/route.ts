export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { intParam, ok, qparams, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { deletePlayerPrice, priceSchema, savePlayerPrice } from "@/server/hosting";
import { body } from "@/server/validate";

/** Creates or updates one row: number of players -> price per person (for one hour). */
export const PUT = route(async (req) => { await requireAdmin(req); await savePlayerPrice(await body(req, priceSchema)); return ok(null); });

export const DELETE = route(async (req) => {
  await requireAdmin(req);
  const q = qparams(req);
  await deletePlayerPrice(intParam(q.get("venueId") ?? "", "venueId"), intParam(q.get("sportId") ?? "", "sportId"), intParam(q.get("players") ?? "", "players"));
  return ok(null);
});
