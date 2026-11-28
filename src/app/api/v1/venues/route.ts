export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, qparams, route } from "@/server/http";
import { searchVenues } from "@/server/venues";

export const GET = route(async (req) => {
  const p = qparams(req);
  return ok(await searchVenues(p.getAll("sport"), p.get("q"), Number(p.get("page") ?? 0), Number(p.get("size") ?? 20)));
});
