export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, route } from "@/server/http";
import { requireUser } from "@/server/auth/guard";
import { myHosted } from "@/server/hosting";

export const GET = route(async (req) => ok(await myHosted((await requireUser(req)).id)));
