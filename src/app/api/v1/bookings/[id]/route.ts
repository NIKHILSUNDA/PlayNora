export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, route, uuidParam } from "@/server/http";
import { requireUser } from "@/server/auth/guard";
import { getBookingForUser } from "@/server/bookings";

export const GET = route(async (req, { params }: { params: { id: string } }) => {
  const user = await requireUser(req);
  return ok(await getBookingForUser(user.id, uuidParam(params.id)));
});
