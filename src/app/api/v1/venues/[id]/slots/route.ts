export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ApiError, intParam, ok, qparams, route } from "@/server/http";
import { availability } from "@/server/bookings";
import { isValidDate } from "@/server/time";

export const GET = route(async (req, { params }: { params: { id: string } }) => {
  const date = qparams(req).get("date");
  if (!date || !isValidDate(date)) throw new ApiError("BAD_REQUEST", "Malformed or invalid request");
  return ok(await availability(intParam(params.id), date));
});
