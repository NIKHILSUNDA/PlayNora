import type { PoolClient } from "pg";
import { exec, one, tx } from "../db";
import { SESSION_SPOTS_TAKEN, SESSION_TAKEN_WHERE } from "../bookings";
import { istInstant, toPaise } from "../time";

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

  // A game booking depends on its game. Locks go payment -> game -> booking (removeGame uses the same order), so a game
  // removal and this payment are strictly serialised: whichever commits first, the other sees its result.
  const link = await one<{ session_id: number | null }>("select session_id from bookings where id = $1", [p.booking_id], c);
  const game = link?.session_id == null ? null
    : await one<{ status: string; total_spots: number; session_date: string; end_time: string }>(
      "select status, total_spots - offline_seats as total_spots, session_date, end_time from game_sessions where id = $1 for update", [link.session_id], c);
  const b = (await one<{ id: string; status: string; reference: string; session_id: number | null; player_count: number | null; lapsed: boolean }>(
    "select id, status, reference, session_id, player_count, hold_expires_at < now() as lapsed from bookings where id = $1 for update", [p.booking_id], c))!;

  // Why a game booking must not be confirmed by this payment (null = fine). Slot bookings keep their own guarantee: the
  // unique index on the slot. Games have none, so they are checked here, under the game lock.
  let blocker: string | null = null;
  if (b.session_id != null && (b.status === "PENDING_PAYMENT" || b.status === "EXPIRED")) {
    if (!game || game.status !== "ACTIVE") blocker = "the game has been removed";
    else if (b.status === "EXPIRED" || b.lapsed) {
      // The hold ran out, so its spots may have been given to someone else (or the game is over).
      if (istInstant(game.session_date, game.end_time).getTime() <= Date.now()) blocker = "the game has ended";
      else {
        const taken = (await one<{ n: number }>(`select ${SESSION_SPOTS_TAKEN} as n from bookings where session_id = $1 and id <> $2 and ${SESSION_TAKEN_WHERE}`, [b.session_id, b.id], c))!.n;
        if (taken + (b.player_count ?? 0) > game.total_spots) blocker = "the game filled up after the hold lapsed";
      }
    }
  }
  if (blocker && b.status === "PENDING_PAYMENT") await exec("update bookings set status = 'EXPIRED', updated_at = now() where id = $1", [b.id], c);

  let confirmed = false;
  if (blocker) {
    // fall through to REFUND_REQUIRED below: the captured money is kept on record and refunded from the Payments page
  } else if (b.status === "PENDING_PAYMENT") {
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
                failure_reason = $4 where id = $1`, [p.id, paymentId, method, `Payment captured but the booking could not be confirmed (${blocker ?? `status ${b.status}`})`], c);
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
