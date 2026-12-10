export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, route } from "@/server/http";
import { hostingOptions } from "@/server/hosting";

/** What a user can host: venues + sports with the admin's fixed prices, and the rules (notice period, max players). */
export const GET = route(async () => ok(await hostingOptions()));
