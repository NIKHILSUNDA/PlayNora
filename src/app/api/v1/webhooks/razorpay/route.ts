export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, route } from "@/server/http";
import { handleWebhook } from "@/server/payments/service";

/** Razorpay server-to-server callback. The raw bytes are needed for signature verification, so nothing parses the body first. */
export const POST = route(async (req) => {
  const raw = Buffer.from(await req.arrayBuffer());
  await handleWebhook(raw, req.headers.get("x-razorpay-signature"), req.headers.get("x-razorpay-event-id"));
  return ok("ok");
});
