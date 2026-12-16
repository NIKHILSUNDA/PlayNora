export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { body } from "@/server/validate";
import { offlineSchema, setOfflineSeats, slotBoard } from "@/server/slots";

export const GET = route(async (req) => {
  await requireAdmin(req);
  return ok(await slotBoard());
});

export const PATCH = route(async (req) => {
  const admin = await requireAdmin(req);
  await setOfflineSeats(await body(req, offlineSchema), admin.id);
  return ok(null);
});
