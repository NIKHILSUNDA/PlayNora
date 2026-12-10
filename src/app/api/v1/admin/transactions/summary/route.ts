export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { transactionSummary } from "@/server/admin/query";

export const GET = route(async (req) => { await requireAdmin(req); return ok(await transactionSummary()); });
