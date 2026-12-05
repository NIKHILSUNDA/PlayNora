import type { PoolClient } from "pg";
import { exec, rows, tx } from "../db";
import { ApiError } from "../http";

/**
 * Deletion safety rules, shared by "delete booking", "delete user" and "delete venue".
 *
 * A booking may only be deleted while NO money is, or may ever have been, attached to it. Anything that touched real money
 * (captured, refund due, refunded) is financial history and stays. A payment is also off limits while it may still be in
 * flight: Razorpay orders stay payable after the hold lapses, so an unpaid order is only treated as dead once it has been
 * quiet for PROCESSING_GRACE_MINUTES after the later of its last update and the booking's hold expiry.
 */
export const PROCESSING_GRACE_MINUTES = 30;

export type BlockCode = "STATUS" | "CAPTURED" | "REFUND_DUE" | "REFUNDED" | "CAPTURED_HISTORY" | "PROCESSING" | "REFUND_IN_PROGRESS";
export interface Block { code: BlockCode; message: string }

export interface PaymentFacts {
  id: string; status: string; provider_order_id: string; provider_payment_id: string | null;
  captured_at: Date | null; refund_started_at: Date | null; updated_at: Date;
}
export interface BookingFacts { id: string; reference: string; status: string; hold_expires_at: Date }

const DELETABLE_STATUSES = ["PENDING_PAYMENT", "EXPIRED", "CANCELLED"];

/** Why this booking (with its payments) must NOT be deleted, or null when deleting it is safe. */
export function bookingDeletionBlock(b: BookingFacts, payments: PaymentFacts[], now = Date.now()): Block | null {
  const ref = b.reference;
  if (!DELETABLE_STATUSES.includes(b.status)) {
    return { code: "STATUS", message: `Booking ${ref} is ${b.status === "CONFIRMED" ? "confirmed" : b.status.toLowerCase()}. Cancel it first; only pending, expired or cancelled bookings can be deleted.` };
  }
  const grace = PROCESSING_GRACE_MINUTES * 60_000;
  for (const p of payments) {
    if (p.status === "CAPTURED") return { code: "CAPTURED", message: `Booking ${ref} has a captured payment, which must be preserved.` };
    if (p.status === "REFUND_REQUIRED") return { code: "REFUND_DUE", message: `Booking ${ref} has an unresolved refund (refund due). Resolve the refund first.` };
    if (p.status === "REFUNDED") return { code: "REFUNDED", message: `Booking ${ref} has a refunded payment. Refunded payments are financial history and are kept.` };
    if (p.provider_payment_id || p.captured_at) return { code: "CAPTURED_HISTORY", message: `Booking ${ref} has a payment that was captured at the gateway, which must be preserved.` };
    if (p.refund_started_at && p.refund_started_at.getTime() > now - grace) return { code: "REFUND_IN_PROGRESS", message: `A refund for booking ${ref} is being processed.` };
    if (p.status === "CREATED") {
      const quietSince = Math.max(p.updated_at.getTime(), b.hold_expires_at.getTime());
      if (quietSince > now - grace) return { code: "PROCESSING", message: `Booking ${ref} has a payment that may still be processing. Try again in a few minutes.` };
    }
  }
  return null;
}

/** Shown when real players hold spots; kept word-for-word because the admin UI and docs refer to it. */
export const GAME_HAS_PLAYERS = "Players have already joined. Cancel (and refund) their bookings first.";

/**
 * Why one booking of a game stops the game being removed (soft-removed: bookings and payments are never touched), or null.
 *  - CONFIRMED bookings and unpaid holds that are still running always block: a player has, or is about to have, a spot.
 *  - A LAPSED hold (status still PENDING_PAYMENT until the daily sweep flips it) is not a player; it must not block. This
 *    is the same rule the admin's "joined" count uses.
 *  - Money that is captured, or may still be arriving, blocks. A payment already flagged refund due / refunded does not:
 *    the game is only hidden, the payment row stays and is refunded from the Payments page as usual.
 */
export function gameBookingBlock(b: BookingFacts, payments: PaymentFacts[], now = Date.now()): Block | null {
  if (b.status === "CONFIRMED") return { code: "STATUS", message: GAME_HAS_PLAYERS };
  if (b.status === "PENDING_PAYMENT" && b.hold_expires_at.getTime() > now) {
    return { code: "PROCESSING", message: `A player is completing payment for this game (booking ${b.reference}). Try again once the hold lapses, in a few minutes.` };
  }
  const block = bookingDeletionBlock(b, payments, now);
  return block && block.code !== "REFUND_DUE" && block.code !== "REFUNDED" ? block : null;
}

/** Venue/user deletion: one sentence summing up every booking that blocks it. */
export function summariseBlocks(blocks: { b: BookingFacts; block: Block }[], subject: string, remedy = "Deactivate it instead, or resolve those bookings first."): string {
  const n = (c: BlockCode[]) => blocks.filter((x) => c.includes(x.block.code)).length;
  const parts: string[] = [];
  const paid = n(["CAPTURED", "CAPTURED_HISTORY"]), due = n(["REFUND_DUE"]), refunded = n(["REFUNDED"]), busy = n(["PROCESSING", "REFUND_IN_PROGRESS"]), live = n(["STATUS"]);
  if (paid) parts.push(`${paid} with a captured payment`);
  if (due) parts.push(`${due} with an unresolved refund`);
  if (refunded) parts.push(`${refunded} with a refunded payment (financial history)`);
  if (busy) parts.push(`${busy} with a payment still processing`);
  if (live) parts.push(`${live} active (confirmed) ${live === 1 ? "booking" : "bookings"}`);
  return `This ${subject} cannot be deleted: ${parts.join(", ")}. ${remedy}`;
}

export type DeletionScope = { bookingId: string } | { venueId: number } | { userId: string };

export interface Loaded { bookings: BookingFacts[]; payments: Map<string, PaymentFacts[]> }

/**
 * Locks and loads everything a deletion depends on. Locks are taken payments-first, then bookings, which is the order
 * the payment settlement code uses (payment, then booking), so the two cannot deadlock each other. The booking lock also
 * stops a new payment order being created for these bookings until the transaction ends.
 */
export async function lockForDeletion(c: PoolClient, scope: DeletionScope): Promise<Loaded> {
  const [cond, arg] = "bookingId" in scope ? ["b.id = $1", scope.bookingId] : "venueId" in scope ? ["b.venue_id = $1", scope.venueId] : ["b.user_id = $1", scope.userId];
  await exec(`select p.id from payments p join bookings b on b.id = p.booking_id where ${cond} order by p.id for update of p`, [arg], c);
  const bookings = await rows<BookingFacts>(`select b.id, b.reference, b.status, b.hold_expires_at from bookings b where ${cond} order by b.id for update of b`, [arg], c);
  const list = await rows<PaymentFacts & { booking_id: string }>(
    `select p.id, p.booking_id, p.status, p.provider_order_id, p.provider_payment_id, p.captured_at, p.refund_started_at, p.updated_at
       from payments p join bookings b on b.id = p.booking_id where ${cond}`, [arg], c);
  const payments = new Map<string, PaymentFacts[]>();
  for (const p of list) payments.set(p.booking_id, [...(payments.get(p.booking_id) ?? []), p]);
  return { bookings, payments };
}

export const blocksOf = (l: Loaded, now = Date.now()) =>
  l.bookings.flatMap((b) => { const block = bookingDeletionBlock(b, l.payments.get(b.id) ?? [], now); return block ? [{ b, block }] : []; });

/**
 * Removes already-verified bookings and their (never-paid) payment attempts. Callers must have checked blocksOf() inside the
 * same transaction. Returns the gateway order ids that were removed, so the audit log can be used to reconcile a late capture.
 */
export async function removeBookings(c: PoolClient, l: Loaded): Promise<{ bookings: number; orderIds: string[] }> {
  const ids = l.bookings.map((b) => b.id);
  if (!ids.length) return { bookings: 0, orderIds: [] };
  const orderIds = [...l.payments.values()].flat().map((p) => p.provider_order_id);
  await exec("delete from payments where booking_id = any($1::uuid[])", [ids], c);
  await exec("delete from bookings where id = any($1::uuid[])", [ids], c);
  return { bookings: ids.length, orderIds };
}

/** Maps lock timeouts / deadlocks / FK violations raised while deleting to a clear, retryable API error. */
export function deletionError(e: unknown): unknown {
  const code = (e as { code?: string })?.code;
  if (code === "55P03" || code === "40P01") return new ApiError("CONFLICT", "These records are being updated by another operation (for example a payment). Please try again in a moment.");
  if (code === "23503") return new ApiError("CONFLICT", "This record is still referenced by other data (payments or bookings), so it cannot be deleted.");
  return e;
}

/** A transaction for deletions: bounded lock wait (so a busy payment can't hang the admin) and friendly error mapping. */
export async function deletionTx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  try {
    return await tx(async (c) => { await exec("set local lock_timeout = '5s'", [], c); return fn(c); });
  } catch (e) {
    throw deletionError(e);
  }
}
