export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, route, uuidParam } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { paymentStatusSchema, setPaymentStatus } from "@/server/admin/write";
import { body } from "@/server/validate";

/** Manual refund reconciliation (Refund due <-> Refunded). Never calls the payment gateway. */
export const PATCH = route(async (req, { params }: { params: { id: string } }) => {
  const admin = await requireAdmin(req);
  return ok(await setPaymentStatus(admin.id, uuidParam(params.id), await body(req, paymentStatusSchema)));
});
