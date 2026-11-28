export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { z } from "zod";
import { ok, route } from "@/server/http";
import { requireUser } from "@/server/auth/guard";
import { createBooking } from "@/server/bookings";
import { body } from "@/server/validate";

const schema = z.object({
  venueId: z.number({ required_error: "venueId is required" }).int(),
  slotId: z.number({ required_error: "slotId is required" }).int(),
  date: z.string({ required_error: "date is required" }).regex(/^\d{4}-\d{2}-\d{2}$/, "date must look like 2026-11-24"),
  sport: z.string().max(80).optional().nullable(),
});

export const POST = route(async (req) => {
  const user = await requireUser(req);
  const input = await body(req, schema);
  return ok(await createBooking(user.id, input, req.headers.get("idempotency-key")), 201);
});
