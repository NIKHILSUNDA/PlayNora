export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, route } from "@/server/http";
import { sessionsAll } from "@/server/sessions";

export const GET = route(async () => ok(await sessionsAll()));
