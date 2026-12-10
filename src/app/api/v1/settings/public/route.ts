export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, route } from "@/server/http";
import { chargedPlatformFee, platform } from "@/server/settings";

/** Public: the platform fee a customer will actually be charged (0 when the admin has switched it off). */
export const GET = route(async () => ok({ platformFee: chargedPlatformFee(await platform()) }));
