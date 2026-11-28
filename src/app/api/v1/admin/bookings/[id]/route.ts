export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, route, uuidParam } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { getBooking } from "@/server/admin/query";

export const GET = route(async (req, { params }: { params: { id: string } }) => { await requireAdmin(req); return ok(await getBooking(uuidParam(params.id))); });
