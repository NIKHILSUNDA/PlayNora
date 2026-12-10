export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, qparams, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { adminListHosted } from "@/server/hosting";

const num = (v: string | null, d: number) => (v && /^\d{1,4}$/.test(v) ? Number(v) : d);

export const GET = route(async (req) => {
  await requireAdmin(req);
  const q = qparams(req);
  return ok(await adminListHosted({ status: q.get("status") ?? undefined, search: q.get("search") ?? undefined, page: num(q.get("page"), 1), pageSize: num(q.get("pageSize"), 10) }));
});
