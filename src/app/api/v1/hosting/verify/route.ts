export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { z } from "zod";
import { ok, route } from "@/server/http";
import { requireUser } from "@/server/auth/guard";
import { rateLimit } from "@/server/auth/ratelimit";
import { verifyHostedPayment } from "@/server/hosting";
import { body } from "@/server/validate";

const schema = z.object({
  razorpayOrderId: z.string().min(1, "Required").max(64),
  razorpayPaymentId: z.string().min(1, "Required").max(64),
  razorpaySignature: z.string().min(1, "Required").max(128),
});

export const POST = route(async (req) => {
  await rateLimit(req, "payment");
  const user = await requireUser(req);
  return ok(await verifyHostedPayment(user.id, await body(req, schema)));
});
