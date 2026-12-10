export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { intParam, ok, qparams, route } from "@/server/http";
import { hostingAvailability } from "@/server/hosting";

/** Slots that are already fully taken on a date, so the Create game form can grey them out. */
export const GET = route(async (req) => {
  const q = qparams(req);
  return ok(await hostingAvailability(intParam(q.get("venueId") ?? "", "venueId"), intParam(q.get("sportId") ?? "", "sportId"), q.get("date") ?? ""));
});
