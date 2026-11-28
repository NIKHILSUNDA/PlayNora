export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, qparams, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { listVenues } from "@/server/admin/query";
import { createVenue, venueSchema } from "@/server/admin/write";
import { body } from "@/server/validate";

export const GET = route(async (req) => { await requireAdmin(req); return ok(await listVenues(qparams(req))); });
export const POST = route(async (req) => {
  const admin = await requireAdmin(req);
  return ok(await createVenue(admin.id, await body(req, venueSchema)), 201);
});
