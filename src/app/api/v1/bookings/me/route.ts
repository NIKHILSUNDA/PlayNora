export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, qparams, route } from "@/server/http";
import { requireUser } from "@/server/auth/guard";
import { listBookingsForUser } from "@/server/bookings";

export const GET = route(async (req) => {
  const user = await requireUser(req);
  const p = qparams(req);
  return ok(await listBookingsForUser(user.id, Number(p.get("page") ?? 0), Number(p.get("size") ?? 10)));
});
