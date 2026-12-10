export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, route } from "@/server/http";
import { authenticate, requireUser } from "@/server/auth/guard";
import { rateLimit } from "@/server/auth/ratelimit";
import { createHostedGame, createHostedSchema, listLiveHosted } from "@/server/hosting";
import { body } from "@/server/validate";

/** Public list of live (paid) hosted games. A signed-in caller also gets isHost / hasJoined flags. */
export const GET = route(async (req) => {
  const user = await authenticate(req);
  return ok(await listLiveHosted(user?.id ?? null));
});

/** Sends a hosting request (no payment yet): the admin is e-mailed and decides. */
export const POST = route(async (req) => {
  await rateLimit(req, "payment");
  const user = await requireUser(req);
  return ok(await createHostedGame(user.id, await body(req, createHostedSchema)), 201);
});
