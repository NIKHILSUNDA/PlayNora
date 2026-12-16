import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { exec, one, rows, tx, violates } from "./db";
import { ApiError } from "./http";
import { HOLD_MINUTES } from "./env";
import { assertNotInMaintenance, BOOKING_SELECT, BookingDto, BookingRow, findByUserAndKey, newReference, SESSION_SPOTS_TAKEN, SESSION_TAKEN_WHERE, toBookingDto } from "./bookings";
import { BookingFacts, deletionTx, gameBookingBlock, PaymentFacts } from "./admin/deletion";
import { chargedPlatformFee, platform } from "./settings";
import { addDays, daysBetween, istInstant, label, money, toPaise, todayIST } from "./time";
import { PHONE_RULE } from "./validate";
import { isAllowedImageUrl } from "./storage";

export type Phase = "LIVE" | "UPCOMING";
export interface SessionDto {
  id: number; sport: string; title: string; level: string; description: string; image: string; phase: Phase;
  joined: number; total: number; fee: number; prize: number; showPrize: boolean; date: string; dayOffset: number; start: string; end: string;
}
interface SessionRow {
  id: number; venue_id: number; sport_name: string; title: string; level: string; description: string; image: string; phase: Phase;
  total_spots: number; offline_seats: number; entry_fee: number; prize: number; show_prize: boolean; session_date: string; start_time: string; end_time: string; status: string;
}

const toDto = (s: SessionRow, joined: number, dayOffset: number): SessionDto => ({
  id: s.id, sport: s.sport_name, title: s.title, level: s.level, description: s.description, image: s.image, phase: s.phase,
  joined, total: s.total_spots, fee: s.entry_fee,
  // A hidden prize is not sent to the public at all (not just hidden by the page).
  prize: s.show_prize ? s.prize : 0, showPrize: s.show_prize, date: s.session_date, dayOffset, start: label(s.start_time), end: label(s.end_time),
});

const SPOTS_TAKEN = SESSION_SPOTS_TAKEN;
const takenWhere = SESSION_TAKEN_WHERE;

async function takenBySession(ids: number[]): Promise<Map<number, number>> {
  const m = new Map<number, number>();
  if (!ids.length) return m;
  for (const r of await rows<{ session_id: number; n: number }>(
    `select session_id, ${SPOTS_TAKEN} as n from bookings where session_id = any($1::bigint[]) and ${takenWhere} group by session_id`, [ids])) m.set(r.session_id, r.n);
  return m;
}

const upcoming = (venueId: number, from: string, db?: PoolClient) =>
  rows<SessionRow>(`select * from game_sessions where venue_id = $1 and status = 'ACTIVE' and session_date >= $2 order by session_date, start_time, id`, [venueId, from], db);

/** Public: games at a venue (today = live, later days = upcoming). */
export async function sessionsForVenue(venueId: number): Promise<SessionDto[]> {
  if (!(await one("select id from venues where id = $1 and status = 'ACTIVE'", [venueId]))) throw new ApiError("NOT_FOUND", "Venue not found");
  const now = Date.now();
  const today = todayIST();
  const list = (await upcoming(venueId, today)).filter((s) => istInstant(s.session_date, s.end_time).getTime() > now);
  const taken = await takenBySession(list.map((s) => s.id));
  return list.map((s) => toDto(s, Math.min((taken.get(s.id) ?? 0) + s.offline_seats, s.total_spots), daysBetween(today, s.session_date)));
}

export interface GameWithVenueDto extends SessionDto { venue: { id: string; name: string; location: string } }

/** Public: every live and upcoming game across all active venues (the Games page). */
export async function sessionsAll(): Promise<GameWithVenueDto[]> {
  const now = Date.now();
  const today = todayIST();
  const list = (await rows<SessionRow & { venue_name: string; venue_location: string }>(
    `select g.*, v.name as venue_name, v.location as venue_location
       from game_sessions g join venues v on v.id = g.venue_id
      where g.status = 'ACTIVE' and v.status = 'ACTIVE' and g.session_date >= $1
      order by g.session_date, g.start_time, g.id`, [today])).filter((s) => istInstant(s.session_date, s.end_time).getTime() > now);
  const taken = await takenBySession(list.map((s) => s.id));
  return list.map((s) => ({
    ...toDto(s, Math.min((taken.get(s.id) ?? 0) + s.offline_seats, s.total_spots), daysBetween(today, s.session_date)),
    venue: { id: String(s.venue_id), name: s.venue_name, location: s.venue_location },
  }));
}

export const joinSchema = z.object({
  players: z.array(z.string().trim().min(2, "Each player name must be 2 to 100 characters").max(100, "Each player name must be 2 to 100 characters"))
    .min(1, "Add at least one player").max(10, "At most 10 players per booking"),
  contactPhone: z.string({ required_error: "Mobile number is required" }).min(1, "Mobile number is required").regex(PHONE_RULE, "Enter a valid phone number"),
});

/** Reserves spots (5-minute hold, same as slot bookings); the normal payment flow confirms them. */
export async function joinSession(userId: string, sessionId: number, req: z.infer<typeof joinSchema>, key: string | null): Promise<BookingDto> {
  if (!key || key.length < 8 || key.length > 100) throw new ApiError("BAD_REQUEST", "Invalid Idempotency-Key");
  try {
    return await tx((c) => doJoin(c, userId, sessionId, req, key));
  } catch (e) {
    if (violates(e, "uq_booking_user_idem")) {
      const replay = await findByUserAndKey(userId, key);
      if (replay && replay.session_id === sessionId) return toBookingDto(replay);
    }
    throw e;
  }
}

async function doJoin(c: PoolClient, userId: string, sessionId: number, req: z.infer<typeof joinSchema>, key: string): Promise<BookingDto> {
  const existing = await findByUserAndKey(userId, key, c);
  if (existing) {
    if (existing.session_id !== sessionId) throw new ApiError("CONFLICT", "This Idempotency-Key was already used for a different request");
    return toBookingDto(existing);
  }
  const settings = await platform();
  assertNotInMaintenance(settings.maintenanceMode);
  // Row lock serialises concurrent joins of the same game so the spot count can never be oversold.
  const s = await one<SessionRow>("select * from game_sessions where id = $1 and status = 'ACTIVE' for update", [sessionId], c);
  if (!s) throw new ApiError("NOT_FOUND", "Game not found");
  const venue = await one<{ id: number }>("select id from venues where id = $1 and status = 'ACTIVE'", [s.venue_id], c);
  if (!venue) throw new ApiError("NOT_FOUND", "Venue not found");
  if (istInstant(s.session_date, s.end_time).getTime() <= Date.now()) throw new ApiError("BAD_REQUEST", "This game has already ended");
  const players = req.players.map((p) => p.trim());
  const taken = (await one<{ n: number }>(`select ${SPOTS_TAKEN} as n from bookings where session_id = $1 and ${takenWhere}`, [s.id], c))!.n;
  const left = s.total_spots - s.offline_seats - taken;
  if (players.length > left) {
    throw new ApiError("SLOT_UNAVAILABLE", left <= 0 ? "This game is full." : `Only ${left} ${left === 1 ? "spot is" : "spots are"} left in this game.`);
  }
  const venuePaise = toPaise(s.entry_fee) * players.length;
  const feePaise = toPaise(chargedPlatformFee(settings));
  const id = randomUUID();
  await exec(
    `insert into bookings (id, reference, user_id, venue_id, slot_id, sport_name, session_id, session_title, session_level, session_fee,
                           player_count, players, contact_name, contact_phone, booking_date, start_time, end_time,
                           venue_amount, platform_fee, total_amount, currency, status, hold_expires_at, idempotency_key)
     values ($1,$2,$3,$4,null,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,'INR','PENDING_PAYMENT', now() + make_interval(mins => $20), $21)`,
    [id, newReference(), userId, venue.id, s.sport_name, s.id, s.title, s.level, s.entry_fee.toFixed(2), players.length, players.join("\n"),
      players[0], req.contactPhone.trim(), s.session_date, s.start_time, s.end_time,
      money(venuePaise), money(feePaise), money(venuePaise + feePaise), HOLD_MINUTES, key], c);
  return toBookingDto((await one<BookingRow>(`${BOOKING_SELECT} where b.id = $1`, [id], c))!);
}

// ---- admin ----

const HHMM_S = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
export const gameSchema = z.object({
  sport: z.string().trim().min(1, "Sport is required").max(80),
  title: z.string().trim().min(1, "Title is required").max(120),
  level: z.string().trim().min(1, "Level is required").max(40),
  description: z.string().trim().max(300, "Keep the description under 300 characters").optional().nullable(),
  image: z.string().trim().max(300).optional().nullable(),
  phase: z.enum(["LIVE", "UPCOMING"], { errorMap: () => ({ message: "Choose Live or Upcoming" }) }),
  totalSpots: z.number({ required_error: "Number of members is required" }).int("Members must be a whole number").min(1, "At least 1 member").max(200, "A game can have at most 200 members"),
  entryFee: z.number({ required_error: "Entry fee is required" }).min(1, "Entry fee must be at least ₹1").max(100000),
  prize: z.number().min(0, "Prize cannot be negative").max(10000000).optional().nullable(),
  /** Show the winning prize to players. Omitted = unchanged (new games default to shown). */
  showPrize: z.boolean().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD"),
  startTime: z.string().regex(HHMM_S, "Use HH:mm"),
  endTime: z.string().regex(HHMM_S, "Use HH:mm"),
});
export const createSessionSchema = gameSchema.extend({ venueId: z.number({ required_error: "venueId is required" }).int() });
export type GameInput = z.infer<typeof gameSchema>;

export interface AdminGameDto {
  id: number; venueId: string; sport: string; title: string; level: string; description: string; image: string; phase: Phase;
  joined: number; total: number; fee: number; prize: number; showPrize: boolean; date: string; startTime: string; endTime: string; status: string; ended: boolean;
}

async function checkGame(venueId: number, input: GameInput): Promise<string> {
  if (input.endTime <= input.startTime) throw new ApiError("VALIDATION_FAILED", "End time must be after start time");
  const image = (input.image ?? "").trim();
  if (image && !isAllowedImageUrl(image)) throw new ApiError("VALIDATION_FAILED", "Game image must be uploaded through PlayNora");
  const sport = await one<{ name: string }>(
    `select s.name from venue_sports vs join sports s on s.id = vs.sport_id where vs.venue_id = $1 and lower(s.name) = lower($2)`, [venueId, input.sport.trim()]);
  if (!sport) throw new ApiError("VALIDATION_FAILED", `This venue does not offer ${input.sport}`);
  return sport.name;
}

const toAdminDto = (s: SessionRow, joined: number): AdminGameDto => ({
  id: s.id, venueId: String(s.venue_id), sport: s.sport_name, title: s.title, level: s.level, description: s.description, image: s.image, phase: s.phase,
  joined, total: s.total_spots, fee: s.entry_fee, prize: s.prize, showPrize: s.show_prize, date: s.session_date, startTime: s.start_time.slice(0, 5), endTime: s.end_time.slice(0, 5),
  status: s.status, ended: istInstant(s.session_date, s.end_time).getTime() <= Date.now(),
});

export async function createSession(input: z.infer<typeof createSessionSchema>): Promise<AdminGameDto> {
  if (!(await one("select id from venues where id = $1", [input.venueId]))) throw new ApiError("NOT_FOUND", "Venue not found");
  const sportName = await checkGame(input.venueId, input);
  const row = await one<SessionRow>(
    `insert into game_sessions (venue_id, sport_name, title, level, description, image, phase, total_spots, entry_fee, prize, session_date, start_time, end_time, show_prize)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning *`,
    [input.venueId, sportName, input.title, input.level, (input.description ?? "").trim(), (input.image ?? "").trim(), input.phase, input.totalSpots,
      input.entryFee.toFixed(2), (input.prize ?? 0).toFixed(2), input.date, input.startTime, input.endTime, input.showPrize ?? true]);
  return toAdminDto(row!, 0);
}

/** Edits a game. Fee/prize changes affect only future joins (bookings keep the fee they were made at). */
export async function updateSession(id: number, input: GameInput): Promise<AdminGameDto> {
  return tx(async (c) => {
    const cur = await one<SessionRow>("select * from game_sessions where id = $1 for update", [id], c);
    if (!cur) throw new ApiError("NOT_FOUND", "Game not found");
    if (cur.status !== "ACTIVE") throw new ApiError("CONFLICT", "A cancelled game cannot be edited");
    const sportName = await checkGame(cur.venue_id, input);
    const taken = (await one<{ n: number }>(`select ${SPOTS_TAKEN} as n from bookings where session_id = $1 and ${takenWhere}`, [id], c))!.n;
    if (input.totalSpots < taken + cur.offline_seats) throw new ApiError("VALIDATION_FAILED", `${taken + cur.offline_seats} spots are already booked, so members cannot be fewer than ${taken + cur.offline_seats}`);
    const row = await one<SessionRow>(
      `update game_sessions set sport_name=$2, title=$3, level=$4, description=$5, image=$6, phase=$7, total_spots=$8, entry_fee=$9, prize=$10,
              session_date=$11, start_time=$12, end_time=$13, show_prize=$14 where id=$1 returning *`,
      [id, sportName, input.title, input.level, (input.description ?? "").trim(), (input.image ?? "").trim(), input.phase, input.totalSpots,
        input.entryFee.toFixed(2), (input.prize ?? 0).toFixed(2), input.date, input.startTime, input.endTime, input.showPrize ?? cur.show_prize], c);
    return toAdminDto(row!, taken + row!.offline_seats);
  });
}

/**
 * Removes a game from the venue page and the admin list. A game that has ended can always be removed, whatever the status of
 * its players' payments: bookings and payments are not touched (they keep their own copy of the game's title, fee and level),
 * so no booking or financial history is lost. A game that has not ended yet can't be removed while players hold spots in it:
 * that means CONFIRMED bookings, unpaid holds still running, or money captured / possibly in flight (see gameBookingBlock).
 * Lapsed unpaid holds are not players and do not block, matching the "joined" count the admin sees.
 */
export const cancelSession = (id: number, actor?: string): Promise<void> => deletionTx((c) => removeGame(c, id, actor));

/** The transaction body of cancelSession (exported so it can be tested against a scripted client). */
export async function removeGame(c: PoolClient, id: number, actor?: string): Promise<void> {
  // Lock order is payments -> game -> bookings, the same as payment settlement (payment, game, booking): a payment landing
  // at the same moment waits for this transaction (and is then refunded, see applyCaptured) instead of deadlocking with it.
  await exec("select p.id from payments p join bookings b on b.id = p.booking_id where b.session_id = $1 order by p.id for update of p", [id], c);
  const s = await one<{ session_date: string; end_time: string }>("select session_date, end_time from game_sessions where id = $1 for update", [id], c);
  if (!s) throw new ApiError("NOT_FOUND", "Game not found");
  const ended = istInstant(s.session_date, s.end_time).getTime() <= Date.now();
  const bookings = await rows<BookingFacts>("select id, reference, status, hold_expires_at from bookings where session_id = $1 order by id for update", [id], c);
  if (!ended && bookings.length) {
    const now = (await one<{ ms: number }>("select (extract(epoch from now()) * 1000)::float8 as ms", [], c))!.ms; // the clock the joined count uses
    const list = await rows<PaymentFacts & { booking_id: string }>(
      `select p.id, p.booking_id, p.status, p.provider_order_id, p.provider_payment_id, p.captured_at, p.refund_started_at, p.updated_at
         from payments p join bookings b on b.id = p.booking_id where b.session_id = $1`, [id], c);
    const payments = new Map<string, PaymentFacts[]>();
    for (const p of list) payments.set(p.booking_id, [...(payments.get(p.booking_id) ?? []), p]);
    for (const b of bookings) {
      const block = gameBookingBlock(b, payments.get(b.id) ?? [], now);
      if (block) throw new ApiError("CONFLICT", block.message);
    }
  }
  // Settle lapsed holds now (the daily sweep would do the same): a payment arriving later for one of them is then refunded,
  // never confirmed into a removed game.
  const lapsed = await exec("update bookings set status = 'EXPIRED', updated_at = now() where session_id = $1 and status = 'PENDING_PAYMENT' and hold_expires_at < now()", [id], c);
  await exec("update game_sessions set status = 'CANCELLED' where id = $1", [id], c);
  if (actor) {
    const details = `${ended ? "ended game" : "upcoming game"}${lapsed ? `; ${lapsed} lapsed unpaid ${lapsed === 1 ? "hold" : "holds"} expired` : ""}`;
    await exec("insert into audit_log (actor_id, action, entity_type, entity_id, details) values ($1,'GAME_REMOVED','GAME',$2,$3)", [actor, String(id), details], c);
  }
}

/** Every active game of a venue from the last week onwards (so just-finished games are still visible to the admin). */
export async function adminListSessions(venueId: number): Promise<AdminGameDto[]> {
  const from = addDays(todayIST(), -7);
  const list = await rows<SessionRow>(
    "select * from game_sessions where venue_id = $1 and status = 'ACTIVE' and session_date >= $2 order by session_date, start_time, id", [venueId, from]);
  const taken = await takenBySession(list.map((s) => s.id));
  return list.map((s) => toAdminDto(s, (taken.get(s.id) ?? 0) + s.offline_seats));
}
