export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { z } from "zod";
import { intParam, ok, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { approveHosted } from "@/server/hosting";
import { body } from "@/server/validate";

/** Approves a request: the host is e-mailed a Pay button. `emailSent:false` tells the admin the mail could not be delivered. */
export const POST = route(async (req, { params }: { params: { id: string } }) => {
  const admin = await requireAdmin(req);
  const b = await body(req, z.object({ note: z.string().trim().max(300).optional() }));
  return ok(await approveHosted(intParam(params.id), admin.id, b.note));
});
