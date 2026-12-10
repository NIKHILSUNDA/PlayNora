export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { hostingSettings, hostingSettingsPatch, updateHostingSettings } from "@/server/hosting";
import { body } from "@/server/validate";

export const GET = route(async (req) => { await requireAdmin(req); return ok(await hostingSettings()); });
export const PATCH = route(async (req) => { await requireAdmin(req); return ok(await updateHostingSettings(await body(req, hostingSettingsPatch))); });
