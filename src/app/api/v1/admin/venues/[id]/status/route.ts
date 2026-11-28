export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { z } from "zod";
import { intParam, ok, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { setVenueStatus } from "@/server/admin/write";
import { body } from "@/server/validate";

const schema = z.object({ status: z.string().min(1, "Status is required"), reason: z.string().max(255).optional().nullable() });

export const PATCH = route(async (req, { params }: { params: { id: string } }) => {
  const admin = await requireAdmin(req);
  const b = await body(req, schema);
  return ok(await setVenueStatus(admin.id, intParam(params.id), b.status, b.reason));
});
