import { randomInt, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { Db, one, pool, rows, tx, violates, exec } from "./db";
import { ApiError } from "./http";
import { HOLD_MINUTES } from "./env";
import { chargedPlatformFee, platform } from "./settings";
import { addDays, hm, label, money, nowTimeIST, plusMinutes, toPaise, todayIST } from "./time";
import type { PageResponse } from "./venues";

const KEY_FORMAT = /^[A-Za-z0-9_-]{8,64}$/;
const REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const newReference = () => "PN" + Array.from({ length: 8 }, () => REF_ALPHABET[randomInt(REF_ALPHABET.length)]).join("");

export interface BookingDto {
  id: string; reference: string; status: string;
  venue: { id: string; name: string; location: string; image: string };
  sport: string | null;
  session: { id: number; title: string; level: string; fee: number } | null;
  players: string[] | null;
  contact: { name: string; phone: string } | null;
  date: string; slot: string; startTime: string; endTime: string;
  venueAmount: number; platformFee: number; total: number; currency: string;
  holdExpiresAt: string; createdAt: string; confirmedAt: string | null;
}

export interface BookingRow {
  id: string; reference: string; user_id: string; venue_id: number; slot_id: number | null; sport_name: string | null;
  booking_date: string; start_time: string; end_time: string; venue_amount: number; platform_fee: number; total_amount: number;
  currency: string; status: string; hold_expires_at: Date; created_at: Date; confirmed_at: Date | null;
  session_id: number | null; session_title: string | null; session_level: string | null; session_fee: number | null;
  player_count: number | null; players: string | null; contact_name: string | null; contact_phone: string | null;
  v_name: string; v_location: string; v_image: string;
}

/** Booking joined with its venue; the columns BookingDto needs. */
export const BOOKING_SELECT = `select b.*, v.name as v_name, v.location as v_location, v.image as v_image
  from bookings b join venues v on v.id = b.venue_id`;

/** An unpaid hold whose time has passed is reported as EXPIRED even before anything flips it in the database. */
export function toBookingDto(b: BookingRow, now = new Date()): BookingDto {
  const status = b.status === "PENDING_PAYMENT" && b.hold_expires_at.getTime() < now.getTime() ? "EXPIRED" : b.status;
  return {
    id: b.id, reference: b.reference, status,
    venue: { id: String(b.venue_id), name: b.v_name, location: b.v_location, image: b.v_image },
    sport: b.sport_name,
    session: b.session_id == null ? null : { id: b.session_id, title: b.session_title ?? "", level: b.session_level ?? "", fee: b.session_fee ?? 0 },
    players: b.players == null ? null : b.players.split("\n"),
    contact: b.contact_phone == null ? null : { name: b.contact_name ?? "", phone: b.contact_phone },
    date: b.booking_date, slot: label(b.start_time), startTime: hm(b.start_time), endTime: hm(b.end_time),
    venueAmount: b.venue_amount, platformFee: b.platform_fee, total: b.total_amount, currency: b.currency,
    holdExpiresAt: b.hold_expires_at.toISOString(), createdAt: b.created_at.toISOString(), confirmedAt: b.confirmed_at?.toISOString() ?? null,
  };
}

/**
 * What counts as a taken spot in a game: confirmed players plus unpaid holds that have not yet lapsed. Shared by the public
 * and admin counts, joining, editing, game removal and late-payment settlement, so they can never disagree.
 */
export const SESSION_SPOTS_TAKEN = `coalesce(sum(player_count), 0)`;
export const SESSION_TAKEN_WHERE = `(status = 'CONFIRMED' or (status = 'PENDING_PAYMENT' and hold_expires_at > now()))`;

export const findByUserAndKey = (userId: string, key: string, db: Db = pool()) =>
  one<BookingRow>(`${BOOKING_SELECT} where b.user_id = $1 and b.idempotency_key = $2`, [userId, key], db);

export interface CreateBookingInput { venueId: number; slotId: number; date: string; sport?: string | null }

const norm = (s: string | null | undefined) => (s && s.trim() ? s.trim().toLowerCase() : null);
const sameRequest = (b: BookingRow, r: CreateBookingInput) =>
  b.venue_id === r.venueId && b.slot_id === r.slotId && b.booking_date === r.date && norm(b.sport_name) === norm(r.sport);
const keyReused = () => new ApiError("IDEMPOTENCY_CONFLICT", "This Idempotency-Key was already used for a different booking");

export function assertNotInMaintenance(maintenance: boolean) {
  if (maintenance) throw new ApiError("MAINTENANCE", "Bookings are temporarily paused for maintenance. Please try again soon.");
}

/**
 * Creates a time-limited hold on a slot. Safe under concurrency and retries: the partial unique index guarantees one
 * active booking per slot/date, and (user, Idempotency-Key) is unique.
 */
export async function createBooking(userId: string, req: CreateBookingInput, key: string | null): Promise<BookingDto> {
  const settings = await platform();
  assertNotInMaintenance(settings.maintenanceMode);
  if (!key || !KEY_FORMAT.test(key)) throw new ApiError("BAD_REQUEST", "Idempotency-Key must be 8-64 characters (letters, digits, - or _)");
  try {
    return await tx((c) => doCreate(c, userId, req, key, chargedPlatformFee(settings), settings.maxAdvanceBookingDays));
  } catch (e) {
    if (violates(e, "uq_booking_user_idem")) {
      // A concurrent request with the same key won the race: return its booking.
      const existing = await findByUserAndKey(userId, key);
      if (!existing) throw new ApiError("CONFLICT", "Please retry your request");
      if (!sameRequest(existing, req)) throw keyReused();
      return toBookingDto(existing);
    }
    if (violates(e, "uq_booking_active_slot")) {
      const existing = await findByUserAndKey(userId, key);
      if (existing && sameRequest(existing, req)) return toBookingDto(existing);
      throw new ApiError("SLOT_UNAVAILABLE", "This slot was just booked by someone else. Please pick another.");
    }
    throw e;
  }
}

function validateDate(date: string, slotStart: string, maxAdvance: number) {
  const today = todayIST();
  if (date < today) throw new ApiError("BAD_REQUEST", "You cannot book a date in the past");
  if (date > addDays(today, maxAdvance)) throw new ApiError("BAD_REQUEST", `Bookings open up to ${maxAdvance} days ahead`);
  if (date === today && slotStart <= nowTimeIST()) {
    throw new ApiError("BAD_REQUEST", "This time slot has already started");
  }
}

async function doCreate(c: PoolClient, userId: string, req: CreateBookingInput, key: string, feeNumber: number, maxAdvance: number): Promise<BookingDto> {
  const existing = await findByUserAndKey(userId, key, c);
  if (existing) return sameRequest(existing, req) ? toBookingDto(existing) : (() => { throw keyReused(); })();

  // Release a lapsed unpaid hold on this slot first, so the unique index doesn't block a legitimate booking.
  await exec(`update bookings set status = 'EXPIRED', updated_at = now()
               where status = 'PENDING_PAYMENT' and hold_expires_at < now() and venue_id = $1 and slot_id = $2 and booking_date = $3`,
    [req.venueId, req.slotId, req.date], c);

  const venue = await one<{ id: number; price_per_hour: number }>("select id, price_per_hour from venues where id = $1 and status = 'ACTIVE'", [req.venueId], c);
  if (!venue) throw new ApiError("NOT_FOUND", "Venue not found");
  const slot = await one<{ id: number; start_time: string; duration_minutes: number }>(
    "select id, start_time, duration_minutes from venue_slots where id = $1 and venue_id = $2 and active", [req.slotId, venue.id], c);
  if (!slot) throw new ApiError("BAD_REQUEST", "Invalid time slot for this venue");
  validateDate(req.date, slot.start_time, maxAdvance);

  let sportName: string | null = null;
  let rate = venue.price_per_hour;
  if (req.sport && req.sport.trim()) {
    const wanted = req.sport.trim();
    const sport = await one<{ id: number; name: string; status: string; price: number | null }>(
      `select s.id, s.name, s.status, p.price_per_hour as price
         from venue_sports vs join sports s on s.id = vs.sport_id
         left join venue_sport_prices p on p.venue_id = vs.venue_id and p.sport_id = s.id
        where vs.venue_id = $1 and lower(s.name) = lower($2)`, [venue.id, wanted], c);
    if (!sport) throw new ApiError("BAD_REQUEST", `This venue does not offer ${wanted}`);
    if (sport.status !== "ACTIVE") throw new ApiError("BAD_REQUEST", `${wanted} is not available for booking right now`);
    sportName = sport.name;
    rate = sport.price ?? venue.price_per_hour;
  }
  const venuePaise = Math.round((toPaise(rate) * slot.duration_minutes) / 60);
  const feePaise = toPaise(feeNumber);
  const id = randomUUID();
  await exec(
    `insert into bookings (id, reference, user_id, venue_id, slot_id, sport_name, booking_date, start_time, end_time,
                           venue_amount, platform_fee, total_amount, currency, status, hold_expires_at, idempotency_key)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'INR','PENDING_PAYMENT', now() + make_interval(mins => $13), $14)`,
    [id, newReference(), userId, venue.id, slot.id, sportName, req.date, slot.start_time, plusMinutes(slot.start_time, slot.duration_minutes),
      money(venuePaise), money(feePaise), money(venuePaise + feePaise), HOLD_MINUTES, key], c);
  const created = await one<BookingRow>(`${BOOKING_SELECT} where b.id = $1`, [id], c);
  return toBookingDto(created!);
}

export interface SlotAvailabilityDto { id: number; label: string; startTime: string; endTime: string; available: boolean }

export async function availability(venueId: number, date: string): Promise<SlotAvailabilityDto[]> {
  const venue = await one("select id from venues where id = $1 and status = 'ACTIVE'", [venueId]);
  if (!venue) throw new ApiError("NOT_FOUND", "Venue not found");
  const maxAdvance = (await platform()).maxAdvanceBookingDays;
  const today = todayIST();
  if (date < today || date > addDays(today, maxAdvance)) throw new ApiError("BAD_REQUEST", `Date must be within the next ${maxAdvance} days`);
  const taken = new Set((await rows<{ slot_id: number }>(
    `select slot_id from bookings where slot_id is not null and venue_id = $1 and booking_date = $2
        and (status = 'CONFIRMED' or (status = 'PENDING_PAYMENT' and hold_expires_at > now()))`, [venueId, date])).map((r) => r.slot_id));
  const nowLocal = nowTimeIST();
  const slots = await rows<{ id: number; start_time: string; duration_minutes: number }>(
    "select id, start_time, duration_minutes from venue_slots where venue_id = $1 and active order by start_time", [venueId]);
  return slots.map((s) => {
    const started = date === today && s.start_time <= nowLocal;
    return { id: s.id, label: label(s.start_time), startTime: hm(s.start_time), endTime: plusMinutes(s.start_time, s.duration_minutes), available: !taken.has(s.id) && !started };
  });
}

export async function getBookingForUser(userId: string, bookingId: string): Promise<BookingDto> {
  const b = await one<BookingRow>(`${BOOKING_SELECT} where b.id = $1`, [bookingId]);
  if (!b || b.user_id !== userId) throw new ApiError("NOT_FOUND", "Booking not found");
  return toBookingDto(b);
}

export async function listBookingsForUser(userId: string, page: number, size: number): Promise<PageResponse<BookingDto>> {
  const p = Math.max(Number.isFinite(page) ? Math.trunc(page) : 0, 0);
  const s = Math.min(Math.max(Number.isFinite(size) ? Math.trunc(size) : 10, 1), 50);
  const total = (await one<{ n: number }>("select count(*) as n from bookings where user_id = $1", [userId]))!.n;
  const list = await rows<BookingRow>(`${BOOKING_SELECT} where b.user_id = $1 order by b.created_at desc, b.id limit $2 offset $3`, [userId, s, p * s]);
  const now = new Date();
  return { items: list.map((b) => toBookingDto(b, now)), page: p, size: s, totalItems: total, totalPages: Math.ceil(total / s) };
}

/** Flips lapsed unpaid holds to EXPIRED (called by the daily cron; reads already treat them as expired). */
export async function expireStaleHolds(): Promise<number> {
  return exec("update bookings set status = 'EXPIRED', updated_at = now() where status = 'PENDING_PAYMENT' and hold_expires_at < now()");
}

