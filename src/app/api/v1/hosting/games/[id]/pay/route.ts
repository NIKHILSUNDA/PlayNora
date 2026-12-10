export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { intParam, ok, route } from "@/server/http";
import { requireUser } from "@/server/auth/guard";
import { rateLimit } from "@/server/auth/ratelimit";
import { createHostedOrder } from "@/server/hosting";

/** Creates (or returns the open) Razorpay order for an approved game. Only the host can pay. */
export const POST = route(async (req, { params }: { params: { id: string } }) => {
  await rateLimit(req, "payment");
  const user = await requireUser(req);
  return ok(await createHostedOrder(user.id, intParam(params.id)), 201);
});
