export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { fillPlayerPrices, fillSchema } from "@/server/hosting";
import { body } from "@/server/validate";

/** Fills every player count (min..max) from the venue's hourly price: price per person = total / players, rounded up. */
export const POST = route(async (req) => { await requireAdmin(req); await fillPlayerPrices(await body(req, fillSchema)); return ok(null); });
