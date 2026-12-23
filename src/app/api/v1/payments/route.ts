export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { z } from "zod";
import { ok, route, uuidParam } from "@/server/http";
import { requireUser } from "@/server/auth/guard";
import { rateLimit } from "@/server/auth/ratelimit";
import { createOrder } from "@/server/payments/service";
import { body } from "@/server/validate";

export const POST = route(async (req) => {
  await rateLimit(req, "payment");
  const user = await requireUser(req);
  const b = await body(req, z.object({ bookingId: z.string({ required_error: "bookingId is required" }), coupon: z.string().max(24).optional() }));
  return ok(await createOrder(user.id, uuidParam(b.bookingId, "bookingId"), b.coupon), 201);
});
