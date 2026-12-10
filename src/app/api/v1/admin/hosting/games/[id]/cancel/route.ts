export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { z } from "zod";
import { intParam, ok, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { cancelHostedByAdmin } from "@/server/hosting";
import { body } from "@/server/validate";

export const POST = route(async (req, { params }: { params: { id: string } }) => {
  const admin = await requireAdmin(req);
  const b = await body(req, z.object({ reason: z.string({ required_error: "A reason is required" }).trim().min(3, "A reason is required").max(300) }));
  return ok(await cancelHostedByAdmin(intParam(params.id), admin.id, b.reason));
});
