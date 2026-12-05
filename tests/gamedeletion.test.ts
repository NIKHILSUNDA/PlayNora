import test from "node:test";
import assert from "node:assert/strict";

process.env.RAZORPAY_KEY_ID = "rzp_test_unit";
process.env.RAZORPAY_KEY_SECRET = "unit-secret";
process.env.RAZORPAY_WEBHOOK_SECRET = "wh-secret";
process.env.JWT_SECRET = "x".repeat(40);

import type { PoolClient } from "pg";
import { gameBookingBlock, GAME_HAS_PLAYERS, type BookingFacts, type PaymentFacts } from "../src/server/admin/deletion";
import { removeGame } from "../src/server/sessions";
import { applyCaptured } from "../src/server/payments/settlement";

const NOW = Date.now();
const min = (m: number) => new Date(NOW + m * 60_000);
const bf = (status: string, holdInMin: number, id = "b1"): BookingFacts => ({ id, reference: `PN-${id}`, status, hold_expires_at: min(holdInMin) });
const pf = (o: Partial<PaymentFacts> = {}): PaymentFacts => ({ id: "p1", status: "CREATED", provider_order_id: "order_1", provider_payment_id: null, captured_at: null, refund_started_at: null, updated_at: min(-600), ...o });
const code = (b: BookingFacts, p: PaymentFacts[] = []) => gameBookingBlock(b, p, NOW)?.code ?? null;

// ---------- pure rule ----------
test("game removal rule: what blocks and what does not", () => {
  assert.equal(code(bf("PENDING_PAYMENT", -600)), null);                       // expired hold, never paid: NOT a player
  assert.equal(code(bf("PENDING_PAYMENT", -600), [pf()]), null);               // ...even with its stale unpaid order
  assert.equal(code(bf("EXPIRED", -600), [pf()]), null);
  assert.equal(code(bf("CANCELLED", -600)), null);                             // cancelled never blocks
  assert.equal(code(bf("CANCELLED", -600), [pf({ status: "REFUNDED", provider_payment_id: "pay_1" })]), null);
  assert.equal(code(bf("CANCELLED", -600), [pf({ status: "REFUND_REQUIRED", provider_payment_id: "pay_1" })]), null); // refund stays possible
  assert.equal(code(bf("CONFIRMED", -600)), "STATUS");                         // players have a spot
  assert.equal(code(bf("PENDING_PAYMENT", 3)), "PROCESSING");                  // hold still running
  assert.equal(code(bf("EXPIRED", -2), [pf({ updated_at: min(-2) })]), "PROCESSING");     // order only just lapsed: payment may be in flight
  assert.equal(code(bf("EXPIRED", -600), [pf({ provider_payment_id: "pay_9" })]), "CAPTURED_HISTORY"); // money at the gateway
  assert.equal(code(bf("CANCELLED", -600), [pf({ status: "CAPTURED", provider_payment_id: "pay_1", captured_at: min(-5) })]), "CAPTURED");
  assert.equal(gameBookingBlock(bf("CONFIRMED", 0), [], NOW)?.message, GAME_HAS_PLAYERS);
  assert.equal(GAME_HAS_PLAYERS, "Players have already joined. Cancel (and refund) their bookings first.");
});

// ---------- scripted in-memory database ----------
interface Game { id: number; status: string; session_date: string; end_time: string; total_spots: number }
interface Booking { id: string; reference: string; status: string; hold_expires_at: Date; session_id: number | null; player_count: number }
interface Payment { id: string; booking_id: string; status: string; provider_order_id: string; provider_payment_id: string | null; captured_at: Date | null; refund_started_at: Date | null; updated_at: Date; amount: number; currency: string; failure_reason?: string }
class FakeDb {
  log: string[] = []; audit: unknown[][] = [];
  constructor(public game: Game, public bookings: Booking[], public payments: Payment[]) {}
  client() { return { query: async (text: string, p: any[] = []) => this.q(text, p) } as unknown as PoolClient; }
  private res(rows: any[], rowCount = rows.length) { return { rows, rowCount }; }
  private takenBy(except?: string) {
    return this.bookings.filter((b) => b.session_id === this.game.id && b.id !== except && (b.status === "CONFIRMED" || (b.status === "PENDING_PAYMENT" && b.hold_expires_at.getTime() > Date.now())))
      .reduce((n, b) => n + b.player_count, 0);
  }
  private q(t: string, p: any[]) {
    const has = (s: string) => t.includes(s);
    // removeGame
    if (has("from payments p join bookings b") && has("for update of p")) { this.log.push("lock payments"); return this.res([]); }
    if (has("from game_sessions where id = $1 for update")) { this.log.push("lock game"); return this.res(p[0] === this.game.id ? [this.game] : []); }
    if (has("from bookings where session_id = $1 order by id for update")) { this.log.push("lock bookings"); return this.res(this.bookings.filter((b) => b.session_id === p[0])); }
    if (has("extract(epoch from now())")) return this.res([{ ms: Date.now() }]);
    if (has("from payments p join bookings b on b.id = p.booking_id where b.session_id")) return this.res(this.payments.map((x) => ({ ...x })));
    if (has("update bookings set status = 'EXPIRED'") && has("session_id = $1")) {
      const hit = this.bookings.filter((b) => b.session_id === p[0] && b.status === "PENDING_PAYMENT" && b.hold_expires_at.getTime() < Date.now());
      hit.forEach((b) => (b.status = "EXPIRED")); return this.res([], hit.length);
    }
    if (has("update game_sessions set status = 'CANCELLED'")) { this.game.status = "CANCELLED"; return this.res([], 1); }
    if (has("insert into audit_log")) { this.audit.push(p); return this.res([], 1); }
    // applyCaptured
    if (has("from payments where provider_order_id")) { this.log.push("lock payment"); const x = this.payments.find((y) => y.provider_order_id === p[0]); return this.res(x ? [x] : []); }
    if (has("select session_id from bookings where id")) return this.res([{ session_id: this.bookings.find((b) => b.id === p[0])!.session_id }]);
    if (has("total_spots, session_date")) { this.log.push("lock game"); return this.res([this.game]); }
    if (has("hold_expires_at < now() as lapsed")) { this.log.push("lock booking"); const b = this.bookings.find((x) => x.id === p[0])!; return this.res([{ ...b, lapsed: b.hold_expires_at.getTime() < Date.now() }]); }
    if (has("coalesce(sum(player_count), 0) as n")) return this.res([{ n: this.takenBy(p[1]) }]);
    if (has("update bookings set status = 'EXPIRED', updated_at = now() where id = $1")) { this.bookings.find((b) => b.id === p[0])!.status = "EXPIRED"; return this.res([], 1); }
    if (has("update bookings set status = 'CONFIRMED'")) {
      const b = this.bookings.find((x) => x.id === p[0])!;
      if (has("and status = 'EXPIRED'") && b.status !== "EXPIRED") return this.res([], 0);
      b.status = "CONFIRMED"; return this.res([], 1);
    }
    if (has("update payments set") && has("'CAPTURED'")) { const x = this.payments.find((y) => y.id === p[0])!; x.status = "CAPTURED"; x.provider_payment_id = p[1]; return this.res([], 1); }
    if (has("update payments set") && has("'REFUND_REQUIRED'")) { const x = this.payments.find((y) => y.id === p[0])!; x.status = "REFUND_REQUIRED"; x.provider_payment_id = p[1]; x.failure_reason = String(p[3] ?? ""); return this.res([], 1); }
    throw new Error(`unscripted SQL: ${t.slice(0, 90)}`);
  }
}
const FUTURE = { id: 7, status: "ACTIVE", session_date: "2099-12-06", end_time: "22:00:00", total_spots: 8 };
const PAST = { ...FUTURE, session_date: "2000-01-01" };
const bk = (id: string, status: string, holdInMin: number, players = 2): Booking => ({ id, reference: `PN-${id}`, status, hold_expires_at: min(holdInMin), session_id: 7, player_count: players });
const pay = (booking_id: string, o: Partial<Payment> = {}): Payment => ({ id: `p-${booking_id}`, booking_id, status: "CREATED", provider_order_id: `order_${booking_id}`, provider_payment_id: null, captured_at: null, refund_started_at: null, updated_at: min(-600), amount: 350, currency: "INR", ...o });
const remove = (db: FakeDb) => removeGame(db.client(), 7, "admin-1");
const blocked = (db: FakeDb, msg?: RegExp) => assert.rejects(remove(db), (e: any) => e.code === "CONFLICT" && (!msg || msg.test(e.message)));

// ---------- removeGame ----------
test("no bookings: the game is removed (and audited)", async () => {
  const db = new FakeDb({ ...FUTURE }, [], []);
  await remove(db);
  assert.equal(db.game.status, "CANCELLED"); assert.equal(db.audit.length, 1);
});

test("THE PRODUCTION BUG: an expired PENDING_PAYMENT hold (0/8 on the dashboard) no longer blocks removal", async () => {
  const db = new FakeDb({ ...FUTURE }, [bk("b1", "PENDING_PAYMENT", -600)], [pay("b1")]);
  await remove(db);
  assert.equal(db.game.status, "CANCELLED");
  assert.equal(db.bookings[0].status, "EXPIRED");        // flipped, so a late payment takes the refund path
  assert.equal(db.payments[0].status, "CREATED");        // nothing financial is touched
});

test("an active hold, a confirmed booking, or money in flight blocks removal and changes nothing", async () => {
  let db = new FakeDb({ ...FUTURE }, [bk("b1", "PENDING_PAYMENT", 3)], [pay("b1")]);
  await blocked(db); assert.equal(db.game.status, "ACTIVE"); assert.equal(db.bookings[0].status, "PENDING_PAYMENT");

  db = new FakeDb({ ...FUTURE }, [bk("b1", "CONFIRMED", -600)], [pay("b1", { status: "CAPTURED", provider_payment_id: "pay_1", captured_at: min(-60) })]);
  await blocked(db, /Players have already joined/); assert.equal(db.game.status, "ACTIVE");

  db = new FakeDb({ ...FUTURE }, [bk("b1", "EXPIRED", -1)], [pay("b1", { updated_at: min(-1) })]);   // order only just lapsed
  await blocked(db, /may still be processing|completing payment/); assert.equal(db.game.status, "ACTIVE");

  db = new FakeDb({ ...FUTURE }, [bk("b1", "EXPIRED", -600)], [pay("b1", { provider_payment_id: "pay_9" })]); // gateway has the money
  await blocked(db); assert.equal(db.game.status, "ACTIVE");
});

test("cancelled bookings never block; one live booking among harmless ones still does", async () => {
  let db = new FakeDb({ ...FUTURE }, [bk("b1", "CANCELLED", -600), bk("b2", "EXPIRED", -600)], [pay("b1", { status: "REFUNDED", provider_payment_id: "pay_1" })]);
  await remove(db); assert.equal(db.game.status, "CANCELLED");
  db = new FakeDb({ ...FUTURE }, [bk("b1", "CANCELLED", -600), bk("b2", "CONFIRMED", -600)], []);
  await blocked(db); assert.equal(db.game.status, "ACTIVE");
});

test("an ended game is always removable (documented behaviour kept)", async () => {
  const db = new FakeDb({ ...PAST }, [bk("b1", "CONFIRMED", -600)], [pay("b1", { status: "CAPTURED", provider_payment_id: "pay_1" })]);
  await remove(db); assert.equal(db.game.status, "CANCELLED"); assert.equal(db.payments[0].status, "CAPTURED");
});

test("unknown game -> NOT_FOUND", async () => {
  const db = new FakeDb({ ...FUTURE }, [], []);
  await assert.rejects(removeGame(db.client(), 999, "a"), (e: any) => e.code === "NOT_FOUND");
});

// ---------- late payments (applyCaptured) ----------
const settle = (db: FakeDb, id = "b1", amountPaise = 35000) => applyCaptured(db.client(), `order_${id}`, `pay_${id}`, amountPaise, "INR", "upi");

test("late payment after the game was removed -> REFUND_REQUIRED, booking never confirmed", async () => {
  const db = new FakeDb({ ...FUTURE }, [bk("b1", "PENDING_PAYMENT", -600)], [pay("b1")]);
  await remove(db);                                       // admin removes the game first
  assert.equal(await settle(db), "REFUND_REQUIRED");
  assert.equal(db.bookings[0].status, "EXPIRED");
  assert.equal(db.payments[0].status, "REFUND_REQUIRED");
  assert.equal(db.payments[0].provider_payment_id, "pay_b1");                       // the money stays on record, refundable
  assert.match(db.payments[0].failure_reason ?? "", /game has been removed/);
});

test("payment that wins the race: confirmed, and the removal is then blocked (both orders are safe)", async () => {
  const db = new FakeDb({ ...FUTURE }, [bk("b1", "PENDING_PAYMENT", 3)], [pay("b1")]);
  assert.equal(await settle(db), "CONFIRMED");
  await blocked(db, /Players have already joined/);
  assert.equal(db.game.status, "ACTIVE"); assert.equal(db.bookings[0].status, "CONFIRMED"); assert.equal(db.payments[0].status, "CAPTURED");
});

test("duplicate webhook is idempotent", async () => {
  const db = new FakeDb({ ...FUTURE }, [bk("b1", "PENDING_PAYMENT", 3)], [pay("b1")]);
  assert.equal(await settle(db), "CONFIRMED");
  assert.equal(await settle(db), "ALREADY_PROCESSED");
  const removed = new FakeDb({ ...FUTURE }, [bk("b1", "PENDING_PAYMENT", -600)], [pay("b1")]);
  await remove(removed);
  assert.equal(await settle(removed), "REFUND_REQUIRED");
  assert.equal(await settle(removed), "ALREADY_PROCESSED");
});

test("late payment on a lapsed hold: confirmed only while the game is active and has room", async () => {
  let db = new FakeDb({ ...FUTURE }, [bk("b1", "PENDING_PAYMENT", -600, 2)], [pay("b1")]);
  assert.equal(await settle(db), "CONFIRMED");                                      // room left, game active
  db = new FakeDb({ ...FUTURE }, [bk("b1", "EXPIRED", -600, 2)], [pay("b1")]);
  assert.equal(await settle(db), "CONFIRMED");
  db = new FakeDb({ ...FUTURE }, [bk("b1", "EXPIRED", -600, 2), bk("b2", "CONFIRMED", -600, 7)], [pay("b1")]);   // 7 + 2 > 8: spots were given away
  assert.equal(await settle(db), "REFUND_REQUIRED");
  assert.equal(db.bookings[0].status, "EXPIRED"); assert.match(db.payments[0].failure_reason ?? "", /filled up/);
  db = new FakeDb({ ...PAST }, [bk("b1", "EXPIRED", -600, 2)], [pay("b1")]);
  assert.equal(await settle(db), "REFUND_REQUIRED");
});

test("lock order is payment -> game -> booking in both settlement and removal (no deadlock between them)", async () => {
  const a = new FakeDb({ ...FUTURE }, [bk("b1", "PENDING_PAYMENT", 3)], [pay("b1")]);
  await settle(a);
  assert.deepEqual(a.log, ["lock payment", "lock game", "lock booking"]);
  const b = new FakeDb({ ...FUTURE }, [bk("b1", "EXPIRED", -600)], [pay("b1")]);
  await remove(b);
  assert.deepEqual(b.log, ["lock payments", "lock game", "lock bookings"]);
});
