export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { intParam, ok, route } from "@/server/http";
import { requireUser } from "@/server/auth/guard";
import { rateLimit } from "@/server/auth/ratelimit";
import { joinSchema, startJoin } from "@/server/hosting";
import { body } from "@/server/validate";

/** Reserves seats for the named players (held for a few minutes) and returns the Razorpay order to pay for them. */
export const POST = route(async (req, { params }: { params: { id: string } }) => {
  await rateLimit(req, "payment");
  const user = await requireUser(req);
  return ok(await startJoin(user.id, intParam(params.id), await body(req, joinSchema)), 201);
});
