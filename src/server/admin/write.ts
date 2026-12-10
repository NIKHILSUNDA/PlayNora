import { z } from "zod";
import type { PoolClient } from "pg";
import { Db, exec, one, pool, rows, tx } from "../db";
import { ApiError } from "../http";
import { isAllowedImageUrl } from "../storage";
import { istInstant } from "../time";
import { refund } from "../payments/refund";
import { blocksOf, deletionTx, lockForDeletion, removeBookings, summariseBlocks } from "./deletion";
import { getBooking, getTransaction, getUser, getVenue } from "./query";
import { PHONE_RULE } from "../validate";
import { AMENITY_NAMES } from "@/lib/amenities";
import { isMapsUrl } from "@/lib/maps";

export async function audit(actor: string | null, action: string, type: string, id: string | null, details: string | null, db: Db = pool()) {
  await exec("insert into audit_log (actor_id, action, entity_type, entity_id, details) values ($1,$2,$3,$4,$5)", [actor, action, type, id, details], db);
}

// ---------------- users & profile ----------------
export async function setUserStatus(actor: string, userId: string, statusName: string) {
  const status = statusName.trim().toUpperCase();
  if (status !== "ACTIVE" && status !== "BLOCKED") throw new ApiError("VALIDATION_FAILED", `Unknown status: ${statusName}`);
  if (actor === userId && status === "BLOCKED") throw new ApiError("BAD_REQUEST", "You cannot block your own account");
  await tx(async (c) => {
    const u = await one<{ email: string }>("update users set status = $2, updated_at = now() where id = $1 returning email", [userId, status], c);
    if (!u) throw new ApiError("NOT_FOUND", "User not found");
    // Blocked users are rejected on every request (status is checked), and their refresh tokens are revoked.
    if (status === "BLOCKED") await exec("update refresh_tokens set revoked_at = now() where user_id = $1 and revoked_at is null", [userId], c);
    await audit(actor, `USER_${status}`, "USER", userId, u.email, c);
  });
  return getUser(userId);
}

export interface SessionUserDto { id: string; name: string; email: string; phone: string; role: string }
const sessionUser = (u: any): SessionUserDto => ({ id: u.id, name: u.full_name, email: u.email, phone: u.phone ?? "", role: u.role });

export async function profile(userId: string): Promise<SessionUserDto> {
  const u = await one("select * from users where id = $1", [userId]);
  if (!u) throw new ApiError("NOT_FOUND", "Account not found");
  return sessionUser(u);
}

export const profileSchema = z.object({
  name: z.string().trim().min(2, "Name must be 2 to 100 characters").max(100, "Name must be 2 to 100 characters"),
  email: z.string().trim().min(1, "Email is required").max(254).email("Enter a valid email"),
  phone: z.string().max(25).optional().nullable(),
});

export async function updateProfile(userId: string, r: z.infer<typeof profileSchema>): Promise<SessionUserDto> {
  const current = await one<{ email: string }>("select email from users where id = $1", [userId]);
  if (!current) throw new ApiError("NOT_FOUND", "Account not found");
  const email = r.email.trim().toLowerCase();
  if (email !== current.email && (await one("select 1 from users where email = $1", [email]))) throw new ApiError("EMAIL_TAKEN", "Another account already uses this email");
  const phone = (r.phone ?? "").replace(/[\s-]/g, "");
  if (phone && !PHONE_RULE.test(phone)) throw new ApiError("VALIDATION_FAILED", "Enter a valid phone number");
  const u = await one("update users set full_name = $2, email = $3, phone = $4, updated_at = now() where id = $1 returning *", [userId, r.name.trim(), email, phone || null]);
  await audit(userId, "PROFILE_UPDATED", "USER", userId, null);
  return sessionUser(u);
}

// ---------------- venues ----------------
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const venueSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(150),
  location: z.string().trim().min(1, "Location is required").max(200),
  description: z.string().max(2000).optional().nullable(),
  pricePerHour: z.number({ required_error: "Price is required" }).min(1, "Price must be at least 1").max(100000),
  sports: z.array(z.string()).min(1, "Choose at least one sport").max(10),
  images: z.array(z.string()).min(1, "Add at least one image").max(8),
  hours: z.object({ open: z.string().regex(HHMM, "Use HH:mm"), close: z.string().regex(HHMM, "Use HH:mm") }),
  status: z.string().min(1, "Status is required"),
  prices: z.record(z.number()).optional().nullable(),
  amenities: z.array(z.string()).max(20).optional(),
  /** undefined = leave as is, null = remove the map location. */
  geo: z.object({
    lat: z.number({ invalid_type_error: "Latitude must be a number" }).min(-90, "Latitude must be between -90 and 90").max(90, "Latitude must be between -90 and 90"),
    lng: z.number({ invalid_type_error: "Longitude must be a number" }).min(-180, "Longitude must be between -180 and 180").max(180, "Longitude must be between -180 and 180"),
    mapUrl: z.string().max(500).optional().nullable(),
    placeName: z.string().max(150).optional().nullable(),
  }).nullable().optional(),
});
export type VenueInput = z.infer<typeof venueSchema>;

const VENUE_STATUSES = ["ACTIVE", "INACTIVE", "PENDING", "REJECTED"];
const parseVenueStatus = (v: string) => {
  const s = v.trim().toUpperCase();
  if (!VENUE_STATUSES.includes(s)) throw new ApiError("VALIDATION_FAILED", `Unknown status: ${v}`);
  return s;
};

/** Writes the venue and its child rows. Returns the venue id. */
async function applyVenue(c: PoolClient, id: number | null, in_: VenueInput): Promise<number> {
  if (in_.hours.close <= in_.hours.open) throw new ApiError("VALIDATION_FAILED", "Closing time must be after opening time");
  const imgs = in_.images.map((s) => s.trim());
  for (const url of imgs) if (!isAllowedImageUrl(url)) throw new ApiError("VALIDATION_FAILED", "Images must be uploaded through PlayNora");
  const wanted = [...new Set(in_.sports.map((s) => s.trim()))];
  const found = await rows<{ id: number; name: string }>("select id, name from sports where name = any($1::text[])", [wanted], c);
  if (found.length !== wanted.length) throw new ApiError("VALIDATION_FAILED", "One or more sports do not exist");
  const status = parseVenueStatus(in_.status);
  const vals = [in_.name.trim(), in_.location.trim(), (in_.description ?? "").trim(), in_.pricePerHour.toFixed(2), in_.hours.open, in_.hours.close, imgs[0], status];

  let venueId = id;
  if (venueId === null) {
    venueId = (await one<{ id: number }>(
      `insert into venues (name, location, description, price_per_hour, open_time, close_time, image, status, submitted_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,'Admin') returning id`, vals, c))!.id;
  } else {
    const n = await exec(
      `update venues set name=$2, location=$3, description=$4, price_per_hour=$5, open_time=$6, close_time=$7, image=$8, status=$9, updated_at=now() where id=$1`, [venueId, ...vals], c);
    if (n === 0) throw new ApiError("NOT_FOUND", "Venue not found");
  }
  if (status !== "REJECTED") await exec("update venues set rejection_reason = null where id = $1", [venueId], c);

  await exec("delete from venue_images where venue_id = $1", [venueId], c);
  await exec("insert into venue_images (venue_id, position, url) select $1::bigint, (ord - 1)::int, u from unnest($2::text[]) with ordinality as t(u, ord)", [venueId, imgs], c);
  await exec("delete from venue_sports where venue_id = $1", [venueId], c);
  await exec("insert into venue_sports (venue_id, sport_id) select $1::bigint, unnest($2::bigint[])", [venueId, found.map((s) => s.id)], c);

  if (in_.prices) {
    await exec("delete from venue_sport_prices where venue_id = $1", [venueId], c);
    for (const [name, price] of Object.entries(in_.prices)) {
      const sport = found.find((s) => s.name.toLowerCase() === name.trim().toLowerCase());
      if (!sport) throw new ApiError("VALIDATION_FAILED", `Price given for a sport this venue does not offer: ${name}`);
      if (!(price >= 1 && price <= 100000)) throw new ApiError("VALIDATION_FAILED", "Sport prices must be between 1 and 100000");
      await exec("insert into venue_sport_prices (venue_id, sport_id, price_per_hour) values ($1,$2,$3) on conflict (venue_id, sport_id) do update set price_per_hour = excluded.price_per_hour",
        [venueId, sport.id, price.toFixed(2)], c);
    }
  }
  if (in_.amenities) {
    // Normalise: trim, drop blanks, map case-insensitive matches onto the canonical catalog name.
    const canon = new Map(AMENITY_NAMES.map((n) => [n.toLowerCase(), n]));
    const names = [...new Set(in_.amenities.map((a) => a.trim()).filter(Boolean).map((a) => canon.get(a.toLowerCase()) ?? a))];
    if (names.some((n) => n.includes("|"))) throw new ApiError("VALIDATION_FAILED", "Amenity names cannot contain the | character");
    // Legacy values already saved on this venue must stay editable; only brand-new custom names are rejected.
    const saved = await one<{ amenities: string | null }>("select amenities from venues where id = $1", [venueId], c);
    const existing = new Set((saved?.amenities ? saved.amenities.split("|") : []).map((a) => a.trim()));
    const unknown = names.filter((n) => !AMENITY_NAMES.includes(n) && !existing.has(n));
    if (unknown.length) throw new ApiError("VALIDATION_FAILED", `Unknown amenity selected: ${unknown.join(", ")}`);
    await exec("update venues set amenities = $2 where id = $1", [venueId, names.join("|")], c);
  }
  if (in_.geo === null) {
    await exec("update venues set latitude = null, longitude = null, map_url = null, place_name = null where id = $1", [venueId], c);
  } else if (in_.geo) {
    const url = (in_.geo.mapUrl ?? "").trim();
    if (url && !isMapsUrl(url)) throw new ApiError("VALIDATION_FAILED", "Map link must be an https Google Maps link");
    await exec("update venues set latitude = $2, longitude = $3, map_url = $4, place_name = $5 where id = $1",
      [venueId, in_.geo.lat.toFixed(6), in_.geo.lng.toFixed(6), url || null, (in_.geo.placeName ?? "").trim() || null], c);
  }
  // Drop prices of sports the venue no longer offers.
  await exec("delete from venue_sport_prices where venue_id = $1 and sport_id <> all($2::bigint[])", [venueId, found.map((s) => s.id)], c);
  await syncSlots(c, venueId, in_.hours.open, in_.hours.close);
  return venueId;
}

/** One bookable slot per hour between opening and closing time; slots that fall outside are deactivated, never deleted. */
async function syncSlots(c: PoolClient, venueId: number, open: string, close: string) {
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const wanted: string[] = [];
  for (let m = toMin(open); m + 60 <= toMin(close); m += 60) wanted.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}:00`);
  await exec("update venue_slots set active = (start_time = any($2::time[])) where venue_id = $1", [venueId, wanted], c);
  await exec("insert into venue_slots (venue_id, start_time) select $1::bigint, t from unnest($2::time[]) as t on conflict (venue_id, start_time) do nothing", [venueId, wanted], c);
}

export async function createVenue(actor: string, in_: VenueInput) {
  const id = await tx(async (c) => {
    const vid = await applyVenue(c, null, in_);
    await audit(actor, "VENUE_CREATED", "VENUE", String(vid), in_.name.trim(), c);
    return vid;
  });
  return getVenue(id);
}
export async function updateVenue(actor: string, id: number, in_: VenueInput) {
  await tx(async (c) => {
    await applyVenue(c, id, in_);
    await audit(actor, "VENUE_UPDATED", "VENUE", String(id), in_.name.trim(), c);
  });
  return getVenue(id);
}
export async function setVenueStatus(actor: string, id: number, statusName: string, reason: string | null | undefined) {
  const status = parseVenueStatus(statusName);
  if (status === "REJECTED" && (!reason || !reason.trim())) throw new ApiError("VALIDATION_FAILED", "A reason is required to reject a venue");
  await tx(async (c) => {
    const n = await exec("update venues set status = $2, rejection_reason = $3, updated_at = now() where id = $1", [id, status, status === "REJECTED" ? reason!.trim() : null], c);
    if (n === 0) throw new ApiError("NOT_FOUND", "Venue not found");
    await audit(actor, `VENUE_${status}`, "VENUE", String(id), reason ?? null, c);
  });
  return getVenue(id);
}
/**
 * Deletes a venue only when no booking of it carries money that must be kept or is still being processed (see deletion.ts).
 * Eligible bookings (unpaid pending / expired, or cancelled with no payment) are removed together with their never-paid
 * payment attempts and the venue's games, in one transaction.
 */
export async function deleteVenue(actor: string, id: number) {
  await deletionTx(async (c) => {
    const v = await one<{ name: string }>("select name from venues where id = $1 for update", [id], c);
    if (!v) throw new ApiError("NOT_FOUND", "Venue not found");
    const loaded = await lockForDeletion(c, { venueId: id });
    const blocks = blocksOf(loaded);
    if (blocks.length) throw new ApiError("CONFLICT", summariseBlocks(blocks, "venue"));
    const removed = await removeBookings(c, loaded);
    await exec("delete from game_sessions where venue_id = $1", [id], c); // every booking of these games was removed above
    await exec("delete from venues where id = $1", [id], c); // slots, images, sports and prices cascade
    await audit(actor, "VENUE_DELETED", "VENUE", String(id), JSON.stringify({ name: v.name, bookingsRemoved: removed.bookings, paymentOrdersRemoved: removed.orderIds }), c);
  });
}

// ---------------- bookings ----------------
/**
 * Cancels a booking and, if it was paid, refunds it through Razorpay. The booking is cancelled and the payment is
 * flagged "refund due" in one transaction; the gateway call follows. If Razorpay is unreachable the booking stays
 * cancelled and the transaction stays "Refund due" so the refund can be retried from the Payments page.
 */
export async function cancelBooking(actor: string, bookingId: string, reason: string) {
  const toRefund = await tx(async (c) => {
    const b = await one<{ status: string; booking_date: string; end_time: string }>("select status, booking_date, end_time from bookings where id = $1 for update", [bookingId], c);
    if (!b) throw new ApiError("NOT_FOUND", "Booking not found");
    if (b.status === "CANCELLED") throw new ApiError("CONFLICT", "This booking is already cancelled");
    if (b.status === "EXPIRED") throw new ApiError("CONFLICT", "This booking was never paid and has already lapsed");
    if (b.status === "CONFIRMED" && istInstant(b.booking_date, b.end_time).getTime() < Date.now()) throw new ApiError("CONFLICT", "Completed bookings cannot be cancelled");
    await exec("update bookings set status = 'CANCELLED', cancel_reason = $2, cancelled_at = now(), updated_at = now() where id = $1", [bookingId, reason], c);
    const captured = await one<{ id: string }>("select id from payments where booking_id = $1 and status = 'CAPTURED' for update", [bookingId], c);
    if (captured) {
      await exec("update payments set status = 'REFUND_REQUIRED', failure_reason = $2, updated_at = now() where id = $1", [captured.id, `Booking cancelled by admin: ${reason}`], c);
    }
    await audit(actor, "BOOKING_CANCELLED", "BOOKING", bookingId, reason, c);
    return captured?.id ?? null;
  });
  if (toRefund) {
    try { await refund(toRefund); }
    catch (e) { if (e instanceof ApiError) console.warn(`Booking ${bookingId} cancelled but refund of payment ${toRefund} is pending: ${e.message}`); else throw e; }
  }
  return getBooking(bookingId);
}

export async function refundTransaction(actor: string, paymentId: string) {
  await refund(paymentId);
  await audit(actor, "PAYMENT_REFUNDED", "PAYMENT", paymentId, null);
  return getTransaction(paymentId);
}

/** Permanently deletes a booking that never carried money (pending / expired / cancelled without a payment obligation). */
export async function deleteBooking(actor: string, bookingId: string) {
  await deletionTx(async (c) => {
    const loaded = await lockForDeletion(c, { bookingId });
    const b = loaded.bookings[0];
    if (!b) throw new ApiError("NOT_FOUND", "Booking not found");
    const blocks = blocksOf(loaded);
    if (blocks.length) throw new ApiError("CONFLICT", blocks[0].block.message);
    const removed = await removeBookings(c, loaded);
    await audit(actor, "BOOKING_DELETED", "BOOKING", bookingId, JSON.stringify({ reference: b.reference, status: b.status, paymentOrdersRemoved: removed.orderIds }), c);
  });
}

// ---------------- manual payment status ----------------
export const paymentStatusSchema = z.object({
  status: z.string({ required_error: "Status is required" }).min(1, "Status is required"),
  reason: z.string({ required_error: "A reason is required" }).trim().min(5, "Give a reason (at least 5 characters)").max(255),
  reference: z.string().trim().max(100, "Reference is too long").optional().nullable(),
  /** The admin's explicit statement that the money really reached the customer; required for REFUNDED. */
  moneyVerified: z.boolean().optional(),
});

/**
 * Manually reconciles the refund status of a payment. This only records what the admin has verified; it never talks to
 * Razorpay and never invents a gateway refund id: manual refunds keep refund_id empty and carry refund_mode = 'MANUAL'.
 *   REFUND_REQUIRED -> REFUNDED          the refund was returned outside the gateway flow (admin verified)
 *   REFUNDED (manual) -> REFUND_REQUIRED undo a mistaken reconcile
 *   CAPTURED -> REFUND_REQUIRED          money must go back, but only once the booking is no longer confirmed
 * Every change is written to payment_status_history and the audit log.
 */
export async function setPaymentStatus(actor: string, paymentId: string, in_: z.infer<typeof paymentStatusSchema>) {
  const raw = in_.status.trim().toUpperCase();
  const to = raw === "REFUND_DUE" ? "REFUND_REQUIRED" : raw;
  if (to !== "REFUND_REQUIRED" && to !== "REFUNDED") throw new ApiError("VALIDATION_FAILED", "Status must be REFUND_REQUIRED (Refund due) or REFUNDED");
  const reference = (in_.reference ?? "").trim() || null;
  await tx(async (c) => {
    const p = await one<{ status: string; provider_payment_id: string | null; refund_id: string | null; refund_mode: string | null; refund_started_at: Date | null; booking_status: string }>(
      `select p.status, p.provider_payment_id, p.refund_id, p.refund_mode, p.refund_started_at, b.status as booking_status
         from payments p join bookings b on b.id = p.booking_id where p.id = $1 for update of p`, [paymentId], c);
    if (!p) throw new ApiError("NOT_FOUND", "Transaction not found");
    if (p.status === to) throw new ApiError("CONFLICT", `This payment is already ${to === "REFUNDED" ? "refunded" : "marked refund due"}`);
    if (p.refund_started_at && p.refund_started_at.getTime() > Date.now() - 120_000) throw new ApiError("CONFLICT", "A gateway refund for this payment is in progress. Wait for it to finish before changing the status.");

    if (to === "REFUNDED") {
      if (p.status !== "REFUND_REQUIRED" || !p.provider_payment_id) throw new ApiError("CONFLICT", "Only a captured payment that is marked Refund due can be marked refunded");
      if (!in_.moneyVerified) throw new ApiError("VALIDATION_FAILED", "Confirm that you verified the money was returned to the customer", { moneyVerified: "Confirmation is required" });
      // refund_id (the gateway's id) stays empty on purpose: this refund did not go through the gateway flow.
      await exec(`update payments set status = 'REFUNDED', refund_mode = 'MANUAL', refund_reference = $2, refund_amount = amount, refunded_at = now(),
                    refund_started_at = null, updated_at = now() where id = $1`, [paymentId, reference], c);
    } else if (p.status === "REFUNDED") {
      if (p.refund_mode !== "MANUAL" || p.refund_id) throw new ApiError("CONFLICT", "This refund was issued through Razorpay and cannot be reverted");
      await exec(`update payments set status = 'REFUND_REQUIRED', refund_mode = null, refund_reference = null, refund_amount = null, refunded_at = null, updated_at = now() where id = $1`, [paymentId], c);
    } else if (p.status === "CAPTURED") {
      if (p.booking_status === "CONFIRMED") throw new ApiError("CONFLICT", "The booking is still confirmed. Cancel the booking instead; that marks the payment Refund due automatically.");
      await exec("update payments set status = 'REFUND_REQUIRED', failure_reason = $2, updated_at = now() where id = $1", [paymentId, `Marked refund due by admin: ${in_.reason}`.slice(0, 255)], c);
    } else {
      throw new ApiError("CONFLICT", "No money was captured for this payment, so there is nothing to refund");
    }
    await exec("insert into payment_status_history (payment_id, from_status, to_status, source, reason, reference, actor_id) values ($1,$2,$3,'MANUAL',$4,$5,$6)",
      [paymentId, p.status, to, in_.reason, reference, actor], c);
    await audit(actor, `PAYMENT_MANUAL_${to}`, "PAYMENT", paymentId, JSON.stringify({ from: p.status, to, reason: in_.reason, reference }), c);
  });
  return getTransaction(paymentId);
}

// ---------------- user deletion ----------------
/**
 * Permanently deletes a customer account. Blocked for admins / protected accounts, for yourself, for anyone with a confirmed
 * or in-progress booking, and for anyone whose history includes captured, refund-due, refunded or processing payments (that
 * history must be kept, so such users should be blocked instead). Otherwise the user's lapsed / cancelled bookings and their
 * never-paid payment attempts are removed with them; refresh and reset tokens cascade.
 */
export async function deleteUser(actor: string, userId: string) {
  await deletionTx(async (c) => {
    const u = await one<{ id: string; email: string; full_name: string; role: string }>("select id, email, full_name, role from users where id = $1 for update", [userId], c);
    if (!u) throw new ApiError("NOT_FOUND", "User not found");
    if (u.id === actor) throw new ApiError("BAD_REQUEST", "You cannot delete your own account");
    if (u.role !== "USER") throw new ApiError("FORBIDDEN", "Administrator and system accounts are protected and cannot be deleted");
    const loaded = await lockForDeletion(c, { userId });
    const active = loaded.bookings.filter((b) => b.status === "CONFIRMED" || (b.status === "PENDING_PAYMENT" && b.hold_expires_at.getTime() > Date.now()));
    if (active.length) throw new ApiError("CONFLICT", `${u.full_name} has ${active.length} active ${active.length === 1 ? "booking" : "bookings"} (confirmed or awaiting payment). Cancel or delete them first.`);
    const blocks = blocksOf(loaded);
    if (blocks.length) throw new ApiError("CONFLICT", summariseBlocks(blocks, "user", "Their payment history must be kept, so block the account instead."));
    const removed = await removeBookings(c, loaded);
    await exec("delete from users where id = $1", [userId], c); // refresh_tokens and password_reset_tokens cascade
    await audit(actor, "USER_DELETED", "USER", userId, JSON.stringify({ email: u.email, name: u.full_name, bookingsRemoved: removed.bookings, paymentOrdersRemoved: removed.orderIds }), c);
  });
}

// ---------------- sports ----------------
export const sportSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  slug: z.string().min(2, "Lowercase letters, digits and hyphens only").max(50).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Lowercase letters, digits and hyphens only"),
  description: z.string().max(500).optional().nullable(),
  image: z.string().max(300).optional().nullable(),
  status: z.string().min(1, "Status is required"),
});
export const statusSchema = z.object({ status: z.string().min(1, "Status is required") });

export interface SportDto { id: string; name: string; slug: string; description: string; image: string; status: string; venuesCount: number }
const parseSportStatus = (v: string) => {
  const s = v.trim().toUpperCase();
  if (s !== "ACTIVE" && s !== "INACTIVE") throw new ApiError("VALIDATION_FAILED", "Status must be ACTIVE or INACTIVE");
  return s;
};
const sportDto = (s: any, venues: number): SportDto => ({ id: String(s.id), name: s.name, slug: s.slug, description: s.description, image: s.image, status: s.status, venuesCount: venues });

export async function listSports(includeInactive: boolean): Promise<SportDto[]> {
  const counts = new Map<number, number>();
  for (const r of await rows<{ sport_id: number; n: number }>(
    "select vs.sport_id, count(*) as n from venue_sports vs join venues v on v.id = vs.venue_id where v.status in ('ACTIVE','INACTIVE') group by vs.sport_id")) counts.set(r.sport_id, r.n);
  const list = await rows(`select * from sports ${includeInactive ? "" : "where status = 'ACTIVE'"} order by id`);
  return list.map((s) => sportDto(s, counts.get(s.id) ?? 0));
}
async function sportWithCount(id: number) {
  const s = await one("select * from sports where id = $1", [id]);
  const n = (await one<{ n: number }>("select count(*) as n from venue_sports vs join venues v on v.id = vs.venue_id where vs.sport_id = $1 and v.status in ('ACTIVE','INACTIVE')", [id]))!.n;
  return sportDto(s, n);
}
function checkSportImage(image: string) {
  if (image && !(image.startsWith("/") && !image.startsWith("//")) && !image.startsWith("https://")) throw new ApiError("VALIDATION_FAILED", "Image must be a site path or an https URL");
}
export async function createSport(in_: z.infer<typeof sportSchema>): Promise<SportDto> {
  const name = in_.name.trim(); const slug = in_.slug.trim(); const image = (in_.image ?? "").trim();
  checkSportImage(image);
  const status = parseSportStatus(in_.status);
  if (await one("select 1 from sports where slug = $1 or name = $2", [slug, name])) throw new ApiError("CONFLICT", "A sport with this name or slug already exists");
  const s = await one<{ id: number }>("insert into sports (slug, name, description, image, status) values ($1,$2,$3,$4,$5) returning id", [slug, name, (in_.description ?? "").trim(), image, status]);
  return sportWithCount(s!.id);
}
export async function updateSport(id: number, in_: z.infer<typeof sportSchema>): Promise<SportDto> {
  const name = in_.name.trim(); const slug = in_.slug.trim(); const image = (in_.image ?? "").trim();
  if (!(await one("select 1 from sports where id = $1", [id]))) throw new ApiError("NOT_FOUND", "Sport not found");
  checkSportImage(image);
  const status = parseSportStatus(in_.status);
  if (await one("select 1 from sports where (slug = $1 or name = $2) and id <> $3", [slug, name, id])) throw new ApiError("CONFLICT", "A sport with this name or slug already exists");
  await exec("update sports set slug=$2, name=$3, description=$4, image=$5, status=$6 where id=$1", [id, slug, name, (in_.description ?? "").trim(), image, status]);
  return sportWithCount(id);
}
export async function setSportStatus(id: number, statusName: string): Promise<SportDto> {
  const status = parseSportStatus(statusName);
  if (!(await exec("update sports set status = $2 where id = $1", [id, status]))) throw new ApiError("NOT_FOUND", "Sport not found");
  return sportWithCount(id);
}
