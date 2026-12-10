export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { getSettings, settingsPatch, updateSettings } from "@/server/settings";
import { body } from "@/server/validate";

export const GET = route(async (req) => { await requireAdmin(req); return ok(await getSettings()); });
export const PATCH = route(async (req) => {
  await requireAdmin(req);
  return ok(await updateSettings(await body(req, settingsPatch)));
});
