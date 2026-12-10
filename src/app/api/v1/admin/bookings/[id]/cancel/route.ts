export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { z } from "zod";
import { ok, route, uuidParam } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { cancelBooking } from "@/server/admin/write";
import { body } from "@/server/validate";

const schema = z.object({ reason: z.string({ required_error: "A reason is required" }).trim().min(1, "A reason is required").max(255) });

export const POST = route(async (req, { params }: { params: { id: string } }) => {
  const admin = await requireAdmin(req);
  return ok(await cancelBooking(admin.id, uuidParam(params.id), (await body(req, schema)).reason));
});
