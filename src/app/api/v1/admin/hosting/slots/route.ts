export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { saveSlot, slotSchema } from "@/server/hosting";
import { body } from "@/server/validate";

/** Creates a slot (no id) or updates one (id): start time and length (the price comes from the sport's target price). */
export const PUT = route(async (req) => { await requireAdmin(req); await saveSlot(await body(req, slotSchema)); return ok(null); });
