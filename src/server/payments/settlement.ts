import type { PoolClient } from "pg";
import { exec, one, tx } from "../db";
import { toPaise } from "../time";

export type SettleResult = "CONFIRMED" | "REFUND_REQUIRED" | "ALREADY_PROCESSED" | "UNKNOWN_ORDER";

/**
 * The single place where a captured payment changes state. Called by both the checkout-verify endpoint and the webhook;
 * the row lock on the payment (then the booking) makes the two paths, and duplicate deliveries, idempotent.
 * Runs inside the caller's transaction.
 */
export async function applyCaptured(c: PoolClient, orderId: string, paymentId: string, amountPaise: number, currency: string, method: string | null): Promise<SettleResult> {
  const p = await one<{ id: string; booking_id: string; status: string; amount: number; currency: string }>(
    "select id, booking_id, status, amount, currency from payments where provider_order_id = $1 for update", [orderId], c);
  if (!p) { console.warn(`Captured event for unknown order ${orderId}`); return "UNKNOWN_ORDER"; }
  if (p.status !== "CREATED") return "ALREADY_PROCESSED";

  if (toPaise(p.amount) !== amountPaise || p.currency.toLowerCase() !== currency.toLowerCase()) {
    console.error(`Amount mismatch on order ${orderId}: expected ${p.amount} ${p.currency} got ${amountPaise} paise ${currency}`);
    await exec(`update payments set provider_payment_id = $2, method = $3, captured_at = now(), updated_at = now(),
                  status = 'REFUND_REQUIRED', failure_reason = 'Captured amount did not match the order' where id = $1`, [p.id, paymentId, method], c);
    return "REFUND_REQUIRED";
  }

  const b = (await one<{ id: string; status: string; reference: string }>("select id, status, reference from bookings where id = $1 for update", [p.booking_id], c))!;
  let confirmed = false;
  if (b.status === "PENDING_PAYMENT") {
    // Still holds the slot (unique index), so confirming is safe even if the hold clock just lapsed.
    await exec("update bookings set status = 'CONFIRMED', confirmed_at = now(), updated_at = now() where id = $1", [b.id], c);
    confirmed = true;
  } else if (b.status === "EXPIRED") {
    // Re-confirms a lapsed booking after a late payment, only if nobody else has taken the slot meanwhile.
    confirmed = (await exec(
      `update bookings set status = 'CONFIRMED', confirmed_at = now(), updated_at = now()
        where id = $1 and status = 'EXPIRED'
          and (slot_id is null or not exists (select 1 from bookings o
                where o.venue_id = bookings.venue_id and o.slot_id = bookings.slot_id and o.booking_date = bookings.booking_date
                  and o.id <> bookings.id and o.status in ('PENDING_PAYMENT', 'CONFIRMED')))`, [b.id], c)) === 1;
  }
  if (confirmed) {
    await exec("update payments set provider_payment_id = $2, method = $3, captured_at = now(), updated_at = now(), status = 'CAPTURED' where id = $1", [p.id, paymentId, method], c);
    return "CONFIRMED";
  }
  await exec(`update payments set provider_payment_id = $2, method = $3, captured_at = now(), updated_at = now(), status = 'REFUND_REQUIRED',
                failure_reason = $4 where id = $1`, [p.id, paymentId, method, `Payment captured but the booking could not be confirmed (status ${b.status})`], c);
  console.error(`Refund required: payment ${paymentId} captured for booking ${b.reference} in status ${b.status}`);
  return "REFUND_REQUIRED";
}

export const settleCaptured = (orderId: string, paymentId: string, amountPaise: number, currency: string, method: string | null) =>
  tx((c) => applyCaptured(c, orderId, paymentId, amountPaise, currency, method));

/** Records the latest failure reason; the order stays open because the customer may retry on the same order. */
export async function recordFailure(c: PoolClient, orderId: string, reason: string | null): Promise<void> {
  const r = (reason ?? "Payment attempt failed").slice(0, 250);
  await exec("update payments set failure_reason = $2, updated_at = now() where provider_order_id = $1 and status = 'CREATED'", [orderId, r], c);
}
