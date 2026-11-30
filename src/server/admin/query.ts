import { one, rows } from "../db";
import { ApiError } from "../http";
import { hm, isValidDate, label, addDays } from "../time";

export interface AdminPage<T> { items: T[]; total: number; page: number; pageSize: number }

// ---- list parameters (page is 1-based, matching the dashboard's contract) ----
interface ListParams { page: number; pageSize: number; search: string | null; sort: string | null; dir: string | null; get: (k: string) => string | null }

function clamp(v: string | null, def: number, min: number, max: number) {
  const n = v == null ? NaN : parseInt(v.trim(), 10);
  return Number.isNaN(n) ? def : Math.min(Math.max(n, min), max);
}
export function listParams(q: URLSearchParams): ListParams {
  return { page: clamp(q.get("page"), 1, 1, 100_000), pageSize: clamp(q.get("pageSize"), 10, 1, 100), search: q.get("search"), sort: q.get("sort"), dir: q.get("dir"), get: (k) => q.get(k) };
}
/** Filter value, or null when absent / "all". */
const filter = (p: ListParams, key: string) => { const v = p.get(key); return !v || !v.trim() || v.trim().toLowerCase() === "all" ? null : v.trim(); };
const upper = (v: string | null) => (v === null ? null : v.toUpperCase());
const escapeLike = (s: string) => s.replace(/!/g, "!!").replace(/%/g, "!%").replace(/_/g, "!_");

function parseDate(v: string | null): string | null {
  if (!v || !v.trim()) return null;
  if (!isValidDate(v.trim())) throw new ApiError("BAD_REQUEST", "Dates must look like 2026-11-24");
  return v.trim();
}

class Where {
  parts: string[] = [];
  args: unknown[] = [];
  push(sql: string, ...vals: unknown[]) {
    let s = sql;
    for (const v of vals) { this.args.push(v); s = s.replace("?", `$${this.args.length}`); }
    this.parts.push(s);
  }
  search(term: string | null, cols: string[]) {
    if (!term || !term.trim()) return;
    this.args.push(`%${escapeLike(term.trim().toLowerCase())}%`);
    const n = this.args.length;
    this.parts.push("(" + cols.map((c) => `lower(${c}::text) like $${n} escape '!'`).join(" or ") + ")");
  }
  /** Whole token inside a delimiter-joined column (e.g. sport "Box Cricket" in "Football|Box Cricket"). */
  token(col: string, token: string | null, sep: string) {
    if (token === null) return;
    this.args.push(`%${escapeLike(sep)}${escapeLike(token)}${escapeLike(sep)}%`);
    this.parts.push(`('${sep}' || ${col} || '${sep}') like $${this.args.length} escape '!'`);
  }
  get sql() { return this.parts.length ? "where " + this.parts.join(" and ") : ""; }
}

async function page<R, T>(view: string, w: Where, p: ListParams, sortable: Record<string, string>, defaultSort: string, map: (r: R) => T): Promise<AdminPage<T>> {
  const col = sortable[p.sort ?? ""] ?? defaultSort;
  const dir = (p.dir ?? "").toLowerCase() === "asc" ? "asc" : "desc";
  const total = (await one<{ n: number }>(`select count(*) as n from ${view} ${w.sql}`, w.args))!.n;
  const list = await rows<R & object>(`select * from ${view} ${w.sql} order by ${col} ${dir}, id asc limit ${p.pageSize} offset ${(p.page - 1) * p.pageSize}`, w.args);
  return { items: list.map(map as (r: object) => T), total, page: p.page, pageSize: p.pageSize };
}

// ---------------- DTOs ----------------
const iso = (d: Date | null) => (d ? d.toISOString() : null);

export interface UserAccountDto { id: string; name: string; email: string; phone: string; role: string; status: string; joinedAt: string; bookingsCount: number; totalSpent: number }
const userDto = (r: any): UserAccountDto => ({ id: r.id, name: r.name, email: r.email, phone: r.phone, role: r.role, status: r.status, joinedAt: iso(r.joined_at)!, bookingsCount: r.bookings_count, totalSpent: r.total_spent });

const split = (s: string | null, sep = "|") => (s ? s.split(sep) : []);
function parsePrices(s: string | null): Record<string, number> {
  const out: Record<string, number> = {};
  for (const part of split(s)) { const i = part.lastIndexOf(":"); if (i > 0) out[part.slice(0, i)] = Number(part.slice(i + 1)); }
  return out;
}
export const venueDto = (r: any) => {
  const prices = parsePrices(r.sport_prices);
  return {
    id: String(r.id), name: r.name, location: r.location, description: r.description, pricePerHour: r.price_per_hour,
    sports: split(r.sport_names), images: split(r.image_urls), hours: { open: hm(r.open_time), close: hm(r.close_time) },
    status: r.status, submittedBy: r.submitted_by, rating: r.rating, reviews: r.review_count, createdAt: iso(r.created_at)!,
    bookingsCount: r.bookings_count, revenue: r.revenue,
    amenities: split(r.amenities),
    geo: r.latitude != null && r.longitude != null ? { lat: r.latitude, lng: r.longitude, mapUrl: r.map_url ?? "", placeName: r.place_name ?? "" } : null,
    ...(r.rejection_reason != null ? { rejectionReason: r.rejection_reason } : {}),
    ...(Object.keys(prices).length ? { prices } : {}),
  };
};
export const bookingDto = (r: any) => ({
  id: r.id, reference: r.reference, userId: r.user_id, userName: r.user_name, userEmail: r.user_email, venueId: String(r.venue_id),
  venueName: r.venue_name, sport: r.sport, date: r.booking_date, slot: label(r.start_time), amount: r.amount, status: r.status,
  paymentStatus: r.payment_status, createdAt: iso(r.created_at)!, ...(r.cancel_reason != null ? { cancelReason: r.cancel_reason } : {}),
});
export const transactionDto = (r: any) => ({
  id: r.id, bookingId: r.booking_id, bookingRef: r.booking_ref, userName: r.user_name, userEmail: r.user_email, amount: r.amount,
  currency: r.currency, method: r.method, status: r.status, razorpayOrderId: r.razorpay_order_id, razorpayPaymentId: r.razorpay_payment_id,
  refundId: r.refund_id, refundAmount: r.refund_amount, failureReason: r.failure_reason, createdAt: iso(r.created_at)!,
  refundMode: r.refund_mode ?? null, refundReference: r.refund_reference ?? null,
});

// ---------------- queries ----------------
export function listUsers(q: URLSearchParams) {
  const p = listParams(q); const w = new Where();
  w.search(p.search, ["name", "email", "phone"]);
  const st = upper(filter(p, "status")); if (st) w.push("status = ?", st);
  return page("admin_user_view", w, p, { name: "name", joinedAt: "joined_at", bookingsCount: "bookings_count", totalSpent: "total_spent" }, "joined_at", userDto);
}
export async function getUser(id: string): Promise<UserAccountDto> {
  const r = await one("select * from admin_user_view where id = $1", [id]);
  if (!r) throw new ApiError("NOT_FOUND", "User not found");
  return userDto(r);
}
export async function userBookings(userId: string) {
  await getUser(userId);
  return (await rows("select * from admin_booking_view where user_id = $1 order by booking_date desc, id asc limit 200", [userId])).map(bookingDto);
}

export function listVenues(q: URLSearchParams) {
  const p = listParams(q); const w = new Where();
  w.search(p.search, ["name", "location"]);
  const st = upper(filter(p, "status")); if (st) w.push("status = ?", st);
  w.token("sport_names", filter(p, "sport"), "|");
  return page("admin_venue_view", w, p, { name: "name", pricePerHour: "price_per_hour", bookingsCount: "bookings_count", createdAt: "created_at" }, "created_at", venueDto);
}
export async function getVenue(id: number) {
  const r = await one("select * from admin_venue_view where id = $1", [id]);
  if (!r) throw new ApiError("NOT_FOUND", "Venue not found");
  return venueDto(r);
}

export function listBookings(q: URLSearchParams) {
  const p = listParams(q); const w = new Where();
  w.search(p.search, ["reference", "user_name", "user_email", "venue_name"]);
  // Abandoned checkouts (EXPIRED) only appear when asked for, so the default list is what it always was.
  const st = upper(filter(p, "status")); if (st) w.push("status = ?", st); else w.push("status <> 'EXPIRED'");
  const pay = upper(filter(p, "payment")); if (pay) w.push("payment_status = ?", pay);
  w.token("sport", filter(p, "sport"), ", ");
  const from = parseDate(p.get("from")); const to = parseDate(p.get("to"));
  if (from) w.push("booking_date >= ?::date", from);
  if (to) w.push("booking_date <= ?::date", to);
  return page("admin_booking_list_view", w, p, { reference: "reference", date: "booking_date", amount: "amount", createdAt: "created_at" }, "booking_date", bookingDto);
}
export async function getBooking(id: string) {
  const r = await one("select * from admin_booking_list_view where id = $1", [id]);
  if (!r) throw new ApiError("NOT_FOUND", "Booking not found");
  return bookingDto(r);
}

export function listTransactions(q: URLSearchParams) {
  const p = listParams(q); const w = new Where();
  w.search(p.search, ["id", "razorpay_order_id", "razorpay_payment_id", "booking_ref", "user_name", "user_email"]);
  const st = upper(filter(p, "status")); if (st) w.push("status = ?", st);
  const method = filter(p, "method"); if (method) w.push("method = ?", method);
  // Inclusive calendar-day range interpreted in India time.
  const from = parseDate(p.get("from")); const to = parseDate(p.get("to"));
  if (from) w.push("created_at >= ?::timestamptz", `${from}T00:00:00+05:30`);
  if (to) w.push("created_at < ?::timestamptz", `${addDays(to, 1)}T00:00:00+05:30`);
  return page("admin_transaction_view", w, p, { amount: "amount", createdAt: "created_at" }, "created_at", transactionDto);
}
export async function getTransaction(id: string) {
  const r = await one("select * from admin_transaction_view where id = $1", [id]);
  if (!r) throw new ApiError("NOT_FOUND", "Transaction not found");
  const history = await rows(
    `select h.from_status, h.to_status, h.reason, h.reference, h.created_at, u.full_name as actor_name, u.email as actor_email
       from payment_status_history h left join users u on u.id = h.actor_id where h.payment_id = $1 order by h.created_at desc, h.id desc`, [id]);
  return {
    ...transactionDto(r),
    statusHistory: history.map((h) => ({ from: h.from_status, to: h.to_status, reason: h.reason, reference: h.reference, at: iso(h.created_at)!, by: h.actor_name ? `${h.actor_name} (${h.actor_email})` : "Unknown admin" })),
  };
}

export async function transactionSummary() {
  const by = new Map<string, { count: number; amount: number }>();
  for (const r of await rows<{ status: string; n: number; total: number }>("select status, count(*) as n, coalesce(sum(amount), 0) as total from admin_transaction_view group by status")) {
    by.set(r.status, { count: r.n, amount: r.total });
  }
  const t = (k: string) => by.get(k) ?? { count: 0, amount: 0 };
  return { success: t("SUCCESS"), pending: t("PENDING"), failed: t("FAILED"), refunded: t("REFUNDED"), refundDue: t("REFUND_DUE") };
}
