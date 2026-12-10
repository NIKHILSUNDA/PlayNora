export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { intParam, ok, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { deleteSlot } from "@/server/hosting";

export const DELETE = route(async (req, { params }: { params: { id: string } }) => { await requireAdmin(req); await deleteSlot(intParam(params.id)); return ok(null); });
