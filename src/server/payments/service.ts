import { priceLocked, quote } from "../coupon";
import { randomUUID } from "node:crypto";
import { exec, isUniqueViolation, one, tx } from "../db";
import { ApiError } from "../http";
import { BookingDto, BookingRow, BOOKING_SELECT, getBookingForUser } from "../bookings";
import { toPaise } from "../time";
import * as gateway from "./razorpay";
import { applyCaptured, recordFailure, settleCaptured } from "./settlement";
import { applyHostedCaptured, notifyHostedPaid, recordHostedFailure } from "../hosting";

export interface PaymentOrderResponse {
  paymentId: string; orderId: string; keyId: string; amount: number; currency: string; bookingId: string;
  bookingReference: string; testMode: boolean; customerName: string; customerEmail: string;
}

function ensurePayable(b: BookingRow) {
  if (b.status === "EXPIRED" || (b.status === "PENDING_PAYMENT" && b.hold_expires_at.getTime() < Date.now())) {
    throw new ApiError("BOOKING_EXPIRED", "Your slot hold has expired. Please select the slot again.");
  }
  if (b.status !== "PENDING_PAYMENT") throw new ApiError("BOOKING_NOT_PAYABLE", "This booking is not awaiting payment");
}

/** Creates (or returns the already-open) Razorpay order for a booking. The gateway call happens outside any DB transaction. */
export async function createOrder(userId: string, bookingId: string, coupon = ""): Promise<PaymentOrderResponse> {
  const b = await one<BookingRow>(`${BOOKING_SELECT} where b.id = $1`, [bookingId]);
  if (!b || b.user_id !== userId) throw new ApiError("NOT_FOUND", "Booking not found");
  ensurePayable(b);
  const user = await one<{ full_name: string; email: string }>("select full_name, email from users where id = $1", [userId]);
  if (!user) throw new ApiError("UNAUTHORIZED", "Account not found");
  const q = quote(b.venue_amount, coupon);
  const total = (toPaise(b.venue_amount) + toPaise(b.platform_fee) - toPaise(q.discount)) / 100;
  const open = await one<{ id: string; provider_order_id: string; amount: number }>("select id, provider_order_id, amount from payments where booking_id = $1 and status = 'CREATED'", [bookingId]);
  const paise = toPaise(total);
  if (open && toPaise(open.amount) !== paise) throw priceLocked();
  const respond = (paymentId: string, orderId: string): PaymentOrderResponse => ({
    paymentId, orderId, keyId: gateway.keyId(), amount: paise, currency: b.currency, bookingId: b.id, bookingReference: b.reference,
    testMode: gateway.isTestMode(), customerName: user.full_name, customerEmail: user.email,
  });
  if (!open) await exec("update bookings set coupon_code = $2, discount_amount = $3, total_amount = $4, updated_at = now() where id = $1 and status = 'PENDING_PAYMENT'", [b.id, q.code, q.discount.toFixed(2), total.toFixed(2)]);
  if (open) return respond(open.id, open.provider_order_id);

  const order = await gateway.createOrder(paise, b.currency, b.reference, { bookingId: b.id, reference: b.reference });
  const paymentId = randomUUID();
  try {
    await exec("insert into payments (id, booking_id, provider_order_id, amount, currency, status) values ($1, $2, $3, $4, $5, 'CREATED')",
      [paymentId, b.id, order.id, total.toFixed(2), b.currency]);
    return respond(paymentId, order.id);
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    // A concurrent request created the open order first: return that one (ours is an unused order).
    const existing = await one<{ id: string; provider_order_id: string }>("select id, provider_order_id from payments where booking_id = $1 and status = 'CREATED'", [bookingId]);
    if (!existing) throw e;
    return respond(existing.id, existing.provider_order_id);
  }
}

/**
 * Called after Razorpay Checkout succeeds in the browser. Nothing the browser says is trusted: the signature is
 * verified, then the payment is fetched from Razorpay and its order, amount and status are checked.
 */
export async function verifyPayment(userId: string, r: { razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string }): Promise<BookingDto> {
  const owned = await one<{ booking_id: string }>(
    `select p.booking_id from payments p join bookings b on b.id = p.booking_id where p.provider_order_id = $1 and b.user_id = $2`, [r.razorpayOrderId, userId]);
  if (!owned) throw new ApiError("NOT_FOUND", "Payment not found");
  if (!gateway.verifyPaymentSignature(r.razorpayOrderId, r.razorpayPaymentId, r.razorpaySignature)) {
    console.warn(`Invalid payment signature for order ${r.razorpayOrderId}`);
    throw new ApiError("PAYMENT_VERIFICATION_FAILED", "Payment signature could not be verified");
  }
  let gp = await gateway.fetchPayment(r.razorpayPaymentId);
  if (gp.orderId !== r.razorpayOrderId) throw new ApiError("PAYMENT_VERIFICATION_FAILED", "Payment does not belong to this order");
  if (gp.status === "authorized") gp = await gateway.capturePayment(gp.id, gp.amountPaise, gp.currency);
  if (gp.status !== "captured") throw new ApiError("PAYMENT_VERIFICATION_FAILED", `Payment was not completed (status: ${gp.status})`);
  const result = await settleCaptured(gp.orderId!, gp.id, gp.amountPaise, gp.currency, gp.method);
  if (result === "REFUND_REQUIRED") {
    throw new ApiError("BOOKING_EXPIRED",
      `Your payment was received but the booking could not be confirmed. It will be refunded; please contact support with your payment id ${gp.id}.`);
  }
  return getBookingForUser(userId, owned.booking_id);
}

/**
 * Verifies the signature over the raw body, records the event id (unique) and applies it in ONE transaction: a
 * redelivery violates the unique key and is acknowledged without being applied twice; a processing failure rolls the
 * event record back so Razorpay's retry is processed properly.
 */
export async function handleWebhook(rawBody: Buffer, signature: string | null, eventId: string | null): Promise<void> {
  if (!gateway.verifyWebhookSignature(rawBody, signature)) throw new ApiError("UNAUTHORIZED", "Invalid webhook signature");
  if (!eventId || !eventId.trim() || eventId.length > 100) throw new ApiError("BAD_REQUEST", "Missing webhook event id");
  const text = rawBody.toString("utf8");
  let root: any;
  try { root = JSON.parse(text); } catch { console.warn(`Webhook ${eventId} has unparseable body; ignoring`); return; }
  const type = String(root?.event ?? "");
  let hostedPaidOrder: string | null = null; // a hosted game that just went live: its e-mails are sent after the transaction commits
  try {
    await tx(async (c) => {
      await exec("insert into webhook_events (provider, event_id, event_type, payload) values ('RAZORPAY', $1, $2, $3)", [eventId, type.slice(0, 60), text], c);
      const pay = root?.payload?.payment?.entity;
      const orderId: string | undefined = pay?.order_id ?? undefined;
      if (!orderId) return;
      if (type === "payment.captured" || type === "order.paid") {
        const r = await applyCaptured(c, orderId, String(pay.id), Number(pay.amount), String(pay.currency), pay.method ?? null);
        // Not a booking order: it may be the host's payment for a hosted game (Hosting feature).
        if (r === "UNKNOWN_ORDER" && (await applyHostedCaptured(c, orderId, String(pay.id), Number(pay.amount), String(pay.currency), pay.method ?? null)) === "CONFIRMED") hostedPaidOrder = orderId;
      } else if (type === "payment.failed") {
        await recordFailure(c, orderId, pay.error_description ?? null);
        await recordHostedFailure(c, orderId, pay.error_description ?? null);
      }
    });
  } catch (e) {
    if (isUniqueViolation(e) && String((e as Error).message).includes("uq_webhook_events")) { console.info(`Duplicate webhook ${eventId} ignored`); return; }
    throw e;
  }
  if (hostedPaidOrder) await notifyHostedPaid(hostedPaidOrder);
}
