export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { z } from "zod";
import { intParam, ok, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { cancelJoinByAdmin } from "@/server/hosting";
import { body } from "@/server/validate";

/** Removes one player booking from a live game and refunds it. */
export const POST = route(async (req, { params }: { params: { id: string } }) => {
  await requireAdmin(req);
  const b = await body(req, z.object({ reason: z.string({ required_error: "A reason is required" }).trim().min(3, "A reason is required").max(200) }));
  return ok(await cancelJoinByAdmin(intParam(params.id), b.reason));
});
