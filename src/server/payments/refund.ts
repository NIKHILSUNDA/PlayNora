import { exec, one, tx } from "../db";
import { ApiError } from "../http";
import { toPaise } from "../time";
import * as gateway from "./razorpay";

const CLAIM_SECONDS = 120;

/**
 * Issues a real Razorpay refund for a payment flagged REFUND_REQUIRED. The payment row is locked and "claimed"
 * (refund_started_at) before the gateway call, so two admins clicking at once cannot both call Razorpay; the gateway
 * call itself happens outside any DB transaction.
 */
export async function refund(paymentId: string): Promise<void> {
  const claim = await tx(async (c) => {
    const p = await one<{ status: string; provider_payment_id: string | null; amount: number; refund_started_at: Date | null }>(
      "select status, provider_payment_id, amount, refund_started_at from payments where id = $1 for update", [paymentId], c);
    if (!p) throw new ApiError("NOT_FOUND", "Transaction not found");
    if (p.status === "REFUNDED") return null;
    if (p.status !== "REFUND_REQUIRED" || !p.provider_payment_id) throw new ApiError("CONFLICT", "Only captured payments marked 'Refund due' can be refunded");
    if (p.refund_started_at && p.refund_started_at.getTime() > Date.now() - CLAIM_SECONDS * 1000) throw new ApiError("CONFLICT", "A refund for this payment is already in progress");
    await exec("update payments set refund_started_at = now() where id = $1", [paymentId], c);
    return { providerPaymentId: p.provider_payment_id, paise: toPaise(p.amount) };
  });
  if (!claim) return;
  let result;
  try {
    result = await gateway.refundPayment(claim.providerPaymentId, claim.paise, { paymentId });
  } catch (e) {
    await exec("update payments set refund_started_at = null where id = $1", [paymentId]);
    throw e;
  }
  await exec(`update payments set status = 'REFUNDED', refund_id = $2, refund_mode = 'GATEWAY', refund_amount = amount, refunded_at = now(), refund_started_at = null, updated_at = now() where id = $1`,
    [paymentId, result.id]);
  console.info(`Refunded payment ${paymentId} via Razorpay refund ${result.id}`);
}
