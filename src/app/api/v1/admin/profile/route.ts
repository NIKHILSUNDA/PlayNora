export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { profile, profileSchema, updateProfile } from "@/server/admin/write";
import { body } from "@/server/validate";

export const GET = route(async (req) => { const a = await requireAdmin(req); return ok(await profile(a.id)); });
export const PUT = route(async (req) => {
  const a = await requireAdmin(req);
  return ok(await updateProfile(a.id, await body(req, profileSchema)));
});
