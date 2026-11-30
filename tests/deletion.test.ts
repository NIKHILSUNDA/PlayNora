import test from "node:test";
import assert from "node:assert/strict";
import { blocksOf, bookingDeletionBlock, summariseBlocks, PROCESSING_GRACE_MINUTES, type BookingFacts, type PaymentFacts } from "../src/server/admin/deletion";

const NOW = Date.parse("2026-11-29T12:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000);
const booking = (status: string, holdMinAgo = 600): BookingFacts => ({ id: "b1", reference: "PN-1", status, hold_expires_at: ago(holdMinAgo) });
const pay = (o: Partial<PaymentFacts> = {}): PaymentFacts => ({ id: "p1", status: "CREATED", provider_order_id: "order_1", provider_payment_id: null, captured_at: null, refund_started_at: null, updated_at: ago(600), ...o });
const code = (b: BookingFacts, p: PaymentFacts[]) => bookingDeletionBlock(b, p, NOW)?.code ?? null;

test("booking deletion: allowed cases", () => {
  assert.equal(code(booking("PENDING_PAYMENT", -10), []), null);              // pending, no payment record (hold still active)
  assert.equal(code(booking("EXPIRED"), []), null);                           // expired, no payment
  assert.equal(code(booking("EXPIRED"), [pay()]), null);                      // expired, stale unpaid order
  assert.equal(code(booking("CANCELLED"), []), null);                         // cancelled, no payment / refund obligation
  assert.equal(code(booking("EXPIRED"), [pay({ failure_reason: "x" } as any)]), null); // failed attempt, no money
});

test("booking deletion: blocked cases", () => {
  assert.equal(code(booking("CONFIRMED"), []), "STATUS");
  assert.equal(code(booking("EXPIRED"), [pay({ status: "CAPTURED", provider_payment_id: "pay_1", captured_at: ago(50) })]), "CAPTURED");
  assert.equal(code(booking("CANCELLED"), [pay({ status: "REFUND_REQUIRED", provider_payment_id: "pay_1" })]), "REFUND_DUE");
  assert.equal(code(booking("CANCELLED"), [pay({ status: "REFUNDED", provider_payment_id: "pay_1" })]), "REFUNDED");
  // an order still inside its hold, or touched a few minutes ago, may be mid-payment
  assert.equal(code(booking("PENDING_PAYMENT", -5), [pay()]), "PROCESSING");
  assert.equal(code(booking("EXPIRED", 600), [pay({ updated_at: ago(PROCESSING_GRACE_MINUTES - 5) })]), "PROCESSING");
  assert.equal(code(booking("EXPIRED", PROCESSING_GRACE_MINUTES - 5), [pay()]), "PROCESSING"); // hold only just lapsed
  assert.equal(code(booking("CANCELLED"), [pay({ refund_started_at: ago(1), status: "CANCELLED" })]), "REFUND_IN_PROGRESS");
  // money captured at the gateway even though the row still says CREATED
  assert.equal(code(booking("EXPIRED"), [pay({ provider_payment_id: "pay_9" })]), "CAPTURED_HISTORY");
});

test("one blocking payment blocks even when another is harmless", () => {
  assert.equal(code(booking("CANCELLED"), [pay({ id: "p0" }), pay({ id: "p2", status: "REFUND_REQUIRED", provider_payment_id: "pay_2" })]), "REFUND_DUE");
});

test("venue / user summaries", () => {
  const loaded = {
    bookings: [booking("CANCELLED"), { ...booking("CANCELLED"), id: "b2", reference: "PN-2" }, { ...booking("EXPIRED"), id: "b3", reference: "PN-3" }],
    payments: new Map([["b1", [pay({ status: "REFUND_REQUIRED", provider_payment_id: "pay_1" })]], ["b2", [pay({ id: "p2", status: "CAPTURED", provider_payment_id: "pay_2" })]]]),
  };
  const blocks = blocksOf(loaded, NOW);
  assert.equal(blocks.length, 2);
  const msg = summariseBlocks(blocks, "venue");
  assert.match(msg, /1 with a captured payment/);
  assert.match(msg, /1 with an unresolved refund/);
  assert.equal(blocksOf({ bookings: [booking("EXPIRED")], payments: new Map() }, NOW).length, 0);
});
