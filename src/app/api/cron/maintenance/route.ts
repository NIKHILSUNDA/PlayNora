export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, route, ApiError } from "@/server/http";
import { safeEqual } from "@/server/auth/crypto";
import { expireStaleHolds } from "@/server/bookings";
import { purgeExpired } from "@/server/auth/service";

/** Called by Vercel Cron (daily). Vercel sends "Authorization: Bearer $CRON_SECRET". Reads already treat lapsed holds as expired. */
export const GET = route(async (req) => {
  const secret = process.env.CRON_SECRET ?? "";
  const given = req.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(given, `Bearer ${secret}`)) throw new ApiError("UNAUTHORIZED", "Authentication required");
  const expiredHolds = await expireStaleHolds();
  return ok({ expiredHolds, ...(await purgeExpired()) });
});
