export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { adminHostingConfig, saveSportConfig, sportConfigSchema } from "@/server/hosting";
import { body } from "@/server/validate";

export const GET = route(async (req) => { await requireAdmin(req); return ok(await adminHostingConfig()); });
/** Players (min/max), courts, target price, switched-off player counts and on/off for one venue + sport. */
export const PUT = route(async (req) => { await requireAdmin(req); await saveSportConfig(await body(req, sportConfigSchema)); return ok(null); });
