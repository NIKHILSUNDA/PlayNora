export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, qparams, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { listTransactions } from "@/server/admin/query";

export const GET = route(async (req) => { await requireAdmin(req); return ok(await listTransactions(qparams(req))); });
