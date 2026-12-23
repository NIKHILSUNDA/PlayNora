import { priceLocked, quote } from "./coupon";
import { randomInt, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { exec, isUniqueViolation, one, rows, tx } from "./db";
import { ApiError } from "./http";
import { siteUrl } from "./env";
import { sendMail } from "./mail";
import { mail, MailContent } from "./hostingMail";
import { checkCapacity, checkHostWindow, checkNames, gameEnd, gameStart, hostingAmount, isPayable, JOIN_HOLD_MINUTES, payDeadline, seatsLeft } from "./hostingRules";
import * as gateway from "./payments/razorpay";
import { platform } from "./settings";
import { hm, label, plusMinutes, toPaise } from "./time";
import { PHONE_RULE } from "./validate";
import { venueName } from "../lib/venueName";
import { closeMinutes, fitsOpeningHours, gameMinutes, gamePricePerPerson, HOSTING_LEVELS, MAX_GAME_MINUTES, MAX_SEATS_PER_JOIN, MIN_GAME_MINUTES, splitPrice, START_STEP_MINUTES, TIME_RE, toMinutes } from "../lib/hosting";
import type {
  AdminHostedGame, AdminHostedPage, CreateHostedInput, HostedGame, HostedPaymentOrder, HostedStatus, HostingBusyWindow, HostingConfigRow, HostingOptions,
  HostingSettings, MyHosting,
} from "../types/hosting";

// ---------------------------------------------------------------------------------------------------------------------
// SQL building blocks. A game's start is stored as an India wall-clock date + time; these turn it into real instants.
// ---------------------------------------------------------------------------------------------------------------------
const START = "((g.game_date + g.start_time) at time zone 'Asia/Kolkata')";
const END = `(${START} + make_interval(mins => g.duration_minutes))`;
const CONFIRMED = "(select coalesce(sum(j.seats), 0) from hosted_game_joins j where j.game_id = g.id and j.status = 'CONFIRMED')";
const HELD = "(select coalesce(sum(j.seats), 0) from hosted_game_joins j where j.game_id = g.id and j.status = 'PENDING_PAYMENT' and j.hold_expires_at > now())";
const sel = (extraCols = "", extraJoins = "") => `select g.*, v.name as venue_name, v.location as venue_location, v.image as venue_image, s.name as sport_name,
    ${START} as start_at, ${END} as end_at, ${CONFIRMED} as confirmed_seats, ${HELD} as held_seats ${extraCols}
  from hosted_games g join venues v on v.id = g.venue_id join sports s on s.id = g.sport_id ${extraJoins}`;
const SELECT = sel();

interface Row {
  id: number; reference: string; host_user_id: string; venue_id: number; sport_id: number; title: string; description: string; level: string;
  game_date: string; start_time: string; duration_minutes: number; total_spots: number; host_name: string; host_phone: string;
  host_seats: number; offline_seats: number; host_players: string[]; price_per_person: number; amount: number; status: HostedStatus; admin_note: string | null;
  decided_at: Date | null; pay_by: Date | null; paid_at: Date | null; created_at: Date; venue_name: string; venue_location: string;
  venue_image: string; sport_name: string; start_at: Date; end_at: Date; confirmed_seats: number; held_seats: number;
}
type AdminRow = Row & { host_email: string; pay_status: string | null; pay_pid: string | null; pay_amount: number | null };

const firstName = (n: string) => n.trim().split(/\s+/)[0] || "Host";
const endLabel = (r: Row) => label(plusMinutes(r.start_time, r.duration_minutes));
const when = (r: Row) => `${r.game_date} · ${label(r.start_time)} – ${endLabel(r)} (IST)`;
const venueLine = (r: Row) => `${venueName(r.venue_name)}, ${r.venue_location}`;
const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

function toDto(r: Row, viewer: string | null, mySeats = 0, full = false): HostedGame {
  const isHost = viewer !== null && viewer === r.host_user_id;
  const private_ = full || isHost;
  const confirmed = Number(r.confirmed_seats);
  return {
    id: String(r.id), reference: r.reference, status: r.status, title: r.title, description: r.description, level: r.level, sport: r.sport_name,
    venue: { id: String(r.venue_id), name: r.venue_name, location: r.venue_location, image: r.venue_image },
    date: r.game_date, startTime: hm(r.start_time), start: label(r.start_time), end: endLabel(r), durationMinutes: r.duration_minutes,
    pricePerPerson: r.price_per_person, totalSpots: r.total_spots, joined: r.host_seats + r.offline_seats + confirmed,
    spotsLeft: seatsLeft(r.total_spots - r.offline_seats, r.host_seats, confirmed, Number(r.held_seats)),
    hostName: private_ ? r.host_name : firstName(r.host_name),
    phase: r.start_at.getTime() <= Date.now() ? "LIVE" : "UPCOMING", isHost, mySeats,
    ...(private_ ? {
      hostPhone: r.host_phone, hostSeats: r.host_seats, hostPlayers: r.host_players, amount: r.amount,
      payBy: r.pay_by ? r.pay_by.toISOString() : null, adminNote: r.admin_note, createdAt: r.created_at.toISOString(),
    } : {}),
  };
}

async function seatsOf(viewer: string | null, ids: number[]): Promise<Map<number, number>> {
  if (!viewer || !ids.length) return new Map();
  const r = await rows<{ game_id: number; n: number }>(
    "select game_id, sum(seats) as n from hosted_game_joins where user_id = $1 and status = 'CONFIRMED' and game_id = any($2::bigint[]) group by game_id", [viewer, ids]);
  return new Map(r.map((x) => [x.game_id, Number(x.n)]));
}
async function present(list: Row[], viewer: string | null): Promise<HostedGame[]> {
  const m = await seatsOf(viewer, list.map((r) => r.id));
  return list.map((r) => toDto(r, viewer, m.get(r.id) ?? 0));
}

// ---------------------------------------------------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------------------------------------------------
interface SettingsRow { enabled: boolean; min_advance_hours: number; payment_window_hours: number; max_advance_days: number; notify_email: string | null }

export async function hostingSettings(): Promise<HostingSettings> {
  const s = await one<SettingsRow>("select * from hosting_settings where id = 1");
  if (!s) throw new Error("hosting_settings row missing; run the database migrations");
  return { enabled: s.enabled, minAdvanceHours: s.min_advance_hours, paymentWindowHours: s.payment_window_hours, maxAdvanceDays: s.max_advance_days, notifyEmail: s.notify_email ?? "" };
}

export const hostingSettingsPatch = z.object({
  enabled: z.boolean().optional(),
  minAdvanceHours: z.number().int().min(1).max(168).optional(),
  paymentWindowHours: z.number().int().min(1).max(72).optional(),
  maxAdvanceDays: z.number().int().min(1).max(365).optional(),
  notifyEmail: z.union([z.literal(""), z.string().trim().email().max(254)]).optional(),
});

export async function updateHostingSettings(p: z.infer<typeof hostingSettingsPatch>): Promise<HostingSettings> {
  const sets: string[] = [];
  const vals: unknown[] = [];
  const add = (col: string, v: unknown) => { if (v !== undefined) { vals.push(v); sets.push(`${col} = $${vals.length}`); } };
  add("enabled", p.enabled); add("min_advance_hours", p.minAdvanceHours); add("payment_window_hours", p.paymentWindowHours); add("max_advance_days", p.maxAdvanceDays);
  add("notify_email", p.notifyEmail === undefined ? undefined : p.notifyEmail === "" ? null : p.notifyEmail);
  if (sets.length) await exec(`update hosting_settings set ${sets.join(", ")}, updated_at = now() where id = 1`, vals);
  return hostingSettings();
}

/** Where new-request mail goes: the Hosting notification address, else the platform support address, else the team inbox. */
async function adminInbox(): Promise<string> {
  try {
    const s = await hostingSettings();
    if (s.notifyEmail) return s.notifyEmail;
    return (await platform()).supportEmail || "team@playnora.co.in";
  } catch { return "team@playnora.co.in"; }
}
const send = (to: string, m: MailContent) => sendMail(to, m.subject, m.text, m.html);
/** Mail must never break the request that triggered it. */
const quietly = async (...jobs: Promise<unknown>[]) => { await Promise.allSettled(jobs); };
const fail = (field: string, message: string) => new ApiError("VALIDATION_FAILED", "Validation failed", { [field]: message });

// ---------------------------------------------------------------------------------------------------------------------
// Expiry. Vercel Cron only runs daily, so every read and payment start also sweeps (cheap, indexed).
// ---------------------------------------------------------------------------------------------------------------------
export async function expireHosted(): Promise<number> {
  await exec("update hosted_game_joins set status = 'EXPIRED', updated_at = now() where status = 'PENDING_PAYMENT' and hold_expires_at < now()");
  return exec(`update hosted_games g set status = 'EXPIRED', updated_at = now()
     where (g.status = 'AWAITING_PAYMENT' and (g.pay_by < now() or ${START} <= now()))
        or (g.status = 'PENDING_APPROVAL' and ${START} < now() + interval '30 minutes')`);
}

// ---------------------------------------------------------------------------------------------------------------------
// Public: what a user can host (only what the admin configured)
// ---------------------------------------------------------------------------------------------------------------------
export async function hostingOptions(): Promise<HostingOptions> {
  const s = await hostingSettings();
  const base = { enabled: s.enabled, minAdvanceHours: s.minAdvanceHours, maxAdvanceDays: s.maxAdvanceDays, maxSeatsPerJoin: MAX_SEATS_PER_JOIN };
  if (!s.enabled) return { ...base, venues: [] };
  // One row per player count the admin priced (inside the sport's min..max and switched on).
  const list = await rows<{ venue_id: number; name: string; location: string; image: string; open_time: string; close_time: string; sport_id: number; sport: string; min_players: number; max_players: number; players: number; price_per_person: number }>(
    `select v.id as venue_id, v.name, v.location, v.image, coalesce(hs.start_time, v.open_time) as open_time, coalesce(hs.end_time, v.close_time) as close_time, s.id as sport_id, s.name as sport, hs.min_players, hs.max_players,
            pp.players, pp.price_per_person
       from hosting_sports hs
       join venues v on v.id = hs.venue_id and v.status = 'ACTIVE'
       join sports s on s.id = hs.sport_id and s.status = 'ACTIVE'
       join venue_sports vs on vs.venue_id = hs.venue_id and vs.sport_id = hs.sport_id
       join hosting_player_prices pp on pp.venue_id = hs.venue_id and pp.sport_id = hs.sport_id and pp.active
                                    and pp.players between hs.min_players and hs.max_players
      where hs.active order by v.name, s.id, pp.players`);
  const venues = new Map<number, HostingOptions["venues"][number]>();
  for (const r of list) {
    const v = venues.get(r.venue_id) ?? { id: r.venue_id, name: r.name, location: r.location, image: r.image, sports: [] };
    let sp = v.sports.find((x) => x.id === r.sport_id);
    if (!sp) { sp = { id: r.sport_id, name: r.sport, minPlayers: r.min_players, maxPlayers: r.max_players, openTime: hm(r.open_time), closeTime: hm(r.close_time), tiers: [] }; v.sports.push(sp); }
    sp.tiers.push({ players: r.players, pricePerPerson: r.price_per_person });
    venues.set(r.venue_id, v);
  }
  return { ...base, venues: [...venues.values()] };
}

/** Times on `date` when every court of this venue + sport is already held by another hosted game, so the form can warn early. */
export async function hostingAvailability(venueId: number, sportId: number, date: string): Promise<{ busy: HostingBusyWindow[] }> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw fail("date", "Choose a valid date");
  const hs = await one<{ courts: number }>("select courts from hosting_sports where venue_id = $1 and sport_id = $2", [venueId, sportId]);
  if (!hs) return { busy: [] };
  const games = await rows<{ s: string; e: string }>(
    `select to_char(${START} at time zone 'Asia/Kolkata', 'HH24:MI') as s, to_char(${END} at time zone 'Asia/Kolkata', 'HH24:MI') as e
       from hosted_games g
      where g.venue_id = $1 and g.sport_id = $2 and g.status in ('AWAITING_PAYMENT', 'LIVE') and g.game_date = $3::date`, [venueId, sportId, date]);
  // A time is busy when at least `courts` games overlap it. Check every 30-minute step of the day.
  const busy: HostingBusyWindow[] = [];
  const at = (m: number) => games.filter((g) => toMinutes(g.s) <= m && (toMinutes(g.e) === 0 ? 1440 : toMinutes(g.e)) > m).length >= hs.courts;
  let from = -1;
  for (let m = 0; m <= 1440; m += START_STEP_MINUTES) {
    const b = m < 1440 && at(m);
    if (b && from < 0) from = m;
    if (!b && from >= 0) { const f = (x: number) => `${String(Math.floor(x / 60) % 24).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`; busy.push({ start: f(from), end: f(m) }); from = -1; }
  }
  return { busy };
}

// ---------------------------------------------------------------------------------------------------------------------
// Create a request
// ---------------------------------------------------------------------------------------------------------------------
const personName = z.string({ required_error: "Enter a name" }).trim().min(2, "Enter a name of 2+ characters").max(60, "Names can be up to 60 characters");

export const createHostedSchema = z.object({
  venueId: z.number({ required_error: "Choose a venue" }).int().positive(),
  sportId: z.number({ required_error: "Choose a sport" }).int().positive(),
  date: z.string({ required_error: "Choose a date" }).regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid date"),
  startTime: z.string({ required_error: "Choose a start time" }).regex(TIME_RE, "Choose a valid start time"),
  endTime: z.string({ required_error: "Choose an end time" }).regex(TIME_RE, "Choose a valid end time"),
  totalSpots: z.number({ required_error: "Choose the number of players" }).int().min(2).max(100),
  players: z.array(personName, { required_error: "Enter the players you are bringing" }).min(1, "At least one player (you)").max(100),
  title: z.string({ required_error: "Give your game a name" }).trim().min(3, "Give your game a name (3+ characters)").max(80),
  level: z.enum(HOSTING_LEVELS, { errorMap: () => ({ message: "Choose a level" }) }),
  description: z.string().trim().max(500, "Keep the description under 500 characters").optional().default(""),
  hostPhone: z.string({ required_error: "Enter your mobile number" }).trim().regex(PHONE_RULE, "Enter a valid mobile number"),
});

const REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newRef = () => "HG" + Array.from({ length: 8 }, () => REF_ALPHABET[randomInt(REF_ALPHABET.length)]).join("");
const MAX_OPEN_REQUESTS = 3;

/** How many hosted games already hold this venue + sport during [from, to). Only paid-for or awaiting-payment games hold a court. */
async function courtsInUse(c: PoolClient | undefined, venueId: number, sportId: number, from: Date, to: Date, exceptId = 0): Promise<number> {
  const r = await one<{ n: number }>(
    `select count(*) as n from hosted_games g where g.venue_id = $1 and g.sport_id = $2 and g.status in ('AWAITING_PAYMENT', 'LIVE') and g.id <> $5
        and ${START} < $4::timestamptz and ${END} > $3::timestamptz`, [venueId, sportId, from, to, exceptId], c);
  return r!.n;
}
const courtLock = (c: PoolClient, venueId: number, sportId: number) => exec("select pg_advisory_xact_lock($1)", [venueId * 1000 + sportId], c);

export async function createHostedGame(userId: string, input: CreateHostedInput): Promise<HostedGame> {
  const s = await hostingSettings();
  if (!s.enabled) throw new ApiError("MAINTENANCE", "Hosting is temporarily unavailable. Please try again later.");
  await expireHosted();

  // The price comes from the admin's player-count table, the opening hours from the venue: never from the client.
  const cfg = await one<{ min_players: number; max_players: number; courts: number; open_time: string; close_time: string; hour_price: number | null }>(
    `select hs.min_players, hs.max_players, hs.courts, coalesce(hs.start_time, v.open_time) as open_time, coalesce(hs.end_time, v.close_time) as close_time,
            (select pp.price_per_person from hosting_player_prices pp where pp.venue_id = hs.venue_id and pp.sport_id = hs.sport_id and pp.players = $3 and pp.active) as hour_price
       from hosting_sports hs
       join venues v on v.id = hs.venue_id and v.status = 'ACTIVE'
       join sports s on s.id = hs.sport_id and s.status = 'ACTIVE'
       join venue_sports vs on vs.venue_id = hs.venue_id and vs.sport_id = hs.sport_id
      where hs.venue_id = $1 and hs.sport_id = $2 and hs.active`, [input.venueId, input.sportId, input.totalSpots]);
  if (!cfg) throw fail("sportId", "This sport is not available for hosting at this venue");
  const cap = checkCapacity(input.totalSpots, cfg.min_players, cfg.max_players);
  if (cap) throw fail(cap.field, cap.message);
  if (cfg.hour_price === null) throw fail("totalSpots", `A game of ${input.totalSpots} players is not available here. Choose another number of players.`);
  const startTime = input.startTime;
  const durationMinutes = gameMinutes(startTime, input.endTime);
  if (toMinutes(startTime) % START_STEP_MINUTES !== 0) throw fail("startTime", "Choose a start time on the hour or half hour");
  if (closeMinutes(input.endTime) % START_STEP_MINUTES !== 0) throw fail("endTime", "Choose an end time on the hour or half hour");
  if (durationMinutes < MIN_GAME_MINUTES) throw fail("endTime", "The game must be at least 1 hour long. Choose a later end time.");
  if (durationMinutes > MAX_GAME_MINUTES) throw fail("endTime", "A game can be at most 6 hours long");
  if (!fitsOpeningHours(hm(cfg.open_time), hm(cfg.close_time), startTime, durationMinutes)) {
    throw fail("startTime", `Games here run between ${label(cfg.open_time)} and ${label(cfg.close_time)}. Choose a start and end time inside that window.`);
  }
  const pricePerPerson = gamePricePerPerson(cfg.hour_price, durationMinutes);
  const slot = { courts: cfg.courts, duration_minutes: durationMinutes, price_per_person: pricePerPerson };

  const bad = checkHostWindow({ date: input.date, startTime }, s);
  if (bad) throw fail(bad.field, bad.message);
  const seats = input.players.length;
  if (seats > input.totalSpots) throw fail("players", `Your group (${seats}) is bigger than the game (${input.totalSpots} players)`);
  // Only the host's own name is needed; the people they bring may stay unnamed ("Guest 2", ...).
  const names = checkNames(input.players, seats, 1);
  if (names.error) throw fail("players", names.error);

  const open = await one<{ n: number }>("select count(*) as n from hosted_games where host_user_id = $1 and status in ('PENDING_APPROVAL', 'AWAITING_PAYMENT')", [userId]);
  if (open!.n >= MAX_OPEN_REQUESTS) throw new ApiError("CONFLICT", `You already have ${MAX_OPEN_REQUESTS} requests in progress. Finish or cancel one before creating another.`);

  const start = gameStart(input.date, startTime);
  const end = gameEnd(input.date, startTime, slot.duration_minutes);
  if ((await courtsInUse(undefined, input.venueId, input.sportId, start, end)) >= slot.courts) {
    throw new ApiError("SLOT_UNAVAILABLE", "That time is already taken on this date. Please pick another time or date.");
  }

  const amount = hostingAmount(slot.price_per_person, seats);
  let id = 0;
  for (let attempt = 0; attempt < 4 && !id; attempt++) {
    try {
      id = (await one<{ id: number }>(
        `insert into hosted_games (reference, host_user_id, venue_id, sport_id, title, description, level, game_date, start_time, duration_minutes,
                                   total_spots, host_name, host_phone, host_seats, host_players, price_per_person, amount)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16, $17) returning id`,
        [newRef(), userId, input.venueId, input.sportId, input.title, input.description, input.level, input.date, startTime, slot.duration_minutes,
         input.totalSpots, names.names[0], input.hostPhone, seats, JSON.stringify(names.names), slot.price_per_person.toFixed(2), amount.toFixed(2)]))!.id;
    } catch (e) { if (!isUniqueViolation(e) || attempt === 3) throw e; }
  }
  const g = (await one<Row>(`${SELECT} where g.id = $1`, [id]))!;
  const user = await one<{ email: string }>("select email from users where id = $1", [userId]);

  const rows_: [string, string][] = [["Reference", g.reference], ["Game", g.title], ["Sport", g.sport_name], ["Venue", venueLine(g)], ["When", when(g)],
    ["Game size", `${g.total_spots} players`], ["Your group", `${seats} ${seats === 1 ? "player" : "players"}: ${names.names.join(", ")}`], ["Price", `${inr(g.price_per_person)} × ${seats} = ${inr(amount)}`]];
  await quietly(
    send(await adminInbox(), mail(`New hosting request ${g.reference}`, "New game hosting request", `${g.host_name} (${g.host_phone}${user ? `, ${user.email}` : ""}) wants to host a game. Approve or reject it in the admin panel.`, rows_, { label: "Review request", url: `${siteUrl()}/admin/hosting` })),
    user ? send(user.email, mail(`We received your hosting request ${g.reference}`, "Request received", "Thanks for choosing to host a game on PlayNora. Our team will review it and email you the payment link once it is approved.", rows_, undefined, "You will not be charged until your request is approved.")) : Promise.resolve(),
  );
  return toDto(g, userId);
}

// ---------------------------------------------------------------------------------------------------------------------
// Public / user reads
// ---------------------------------------------------------------------------------------------------------------------
/** Paid (LIVE) games that have not ended yet. */
export async function listLiveHosted(viewer: string | null): Promise<HostedGame[]> {
  await expireHosted();
  const list = await rows<Row>(`${SELECT} where g.status = 'LIVE' and v.status = 'ACTIVE' and ${END} > now() order by start_at asc, g.id asc limit 100`);
  return present(list, viewer);
}

export async function myHosted(userId: string): Promise<MyHosting> {
  await expireHosted();
  const s = await hostingSettings();
  const hosted = await rows<Row>(`${SELECT} where g.host_user_id = $1 order by g.created_at desc limit 50`, [userId]);
  const joins = await rows<Row & { join_id: number; join_seats: number; join_names: string[]; join_amount: number }>(
    `${sel(", j.id as join_id, j.seats as join_seats, j.names as join_names, j.amount as join_amount", "join hosted_game_joins j on j.game_id = g.id and j.user_id = $1 and j.status = 'CONFIRMED'")}
      where ${END} > now() order by start_at asc, j.id limit 50`, [userId]);
  return {
    hosted: hosted.map((r) => toDto(r, userId)),
    joined: joins.map((r) => ({
      joinId: String(r.join_id), seats: r.join_seats, names: r.join_names, amount: r.join_amount,
      cancellable: r.start_at.getTime() >= Date.now() + s.minAdvanceHours * 3_600_000, game: toDto(r, userId, r.join_seats),
    })),
  };
}

export async function getHostedForHost(userId: string, id: number): Promise<HostedGame> {
  await expireHosted();
  const g = await one<Row>(`${SELECT} where g.id = $1`, [id]);
  if (!g || g.host_user_id !== userId) throw new ApiError("NOT_FOUND", "Game not found");
  return toDto(g, userId);
}

async function gameForViewer(viewer: string, id: number): Promise<HostedGame> {
  const g = await one<Row>(`${SELECT} where g.id = $1`, [id]);
  if (!g) throw new ApiError("NOT_FOUND", "Game not found");
  return (await present([g], viewer))[0];
}

/** The host withdraws a request that has not been paid yet. A paid game must be cancelled by the PlayNora team (money is involved). */
export async function cancelOwnHosted(userId: string, id: number): Promise<HostedGame> {
  const g0 = await one<{ host_user_id: string; status: HostedStatus }>("select host_user_id, status from hosted_games where id = $1", [id]);
  if (!g0 || g0.host_user_id !== userId) throw new ApiError("NOT_FOUND", "Game not found");
  if (g0.status === "LIVE") throw new ApiError("CONFLICT", "This game is already paid and live. Please contact PlayNora support to cancel it.");
  const n = await exec("update hosted_games set status = 'CANCELLED', updated_at = now() where id = $1 and status in ('PENDING_APPROVAL', 'AWAITING_PAYMENT')", [id]);
  if (n === 0) throw new ApiError("CONFLICT", "This request can no longer be cancelled");
  return getHostedForHost(userId, id);
}

// ---------------------------------------------------------------------------------------------------------------------
// Razorpay orders (host payment or join payment). Same verified-signature + webhook approach as booking payments.
// ---------------------------------------------------------------------------------------------------------------------
async function openOrder(o: { userId: string; gameId: number; joinId: number | null; reference: string; receipt: string; amount: number; description: string; coupon?: string }): Promise<HostedPaymentOrder> {
  const user = await one<{ full_name: string; email: string }>("select full_name, email from users where id = $1", [o.userId]);
  if (!user) throw new ApiError("UNAUTHORIZED", "Account not found");
  const q = quote(o.amount, o.coupon);
  const amount = (toPaise(o.amount) - toPaise(q.discount)) / 100;
  const paise = toPaise(amount);
  const respond = (paymentId: string, orderId: string): HostedPaymentOrder => ({
    paymentId, orderId, keyId: gateway.keyId(), amount: paise, currency: "INR", gameId: String(o.gameId), ...(o.joinId ? { joinId: String(o.joinId) } : {}),
    reference: o.reference, testMode: gateway.isTestMode(), customerName: user.full_name, customerEmail: user.email, description: o.description,
  });
  const existingSql = o.joinId === null
    ? ["select id, provider_order_id, amount from hosted_game_payments where game_id = $1 and join_id is null and status = 'CREATED'", [o.gameId]] as const
    : ["select id, provider_order_id, amount from hosted_game_payments where join_id = $1 and status = 'CREATED'", [o.joinId]] as const;
  const open = await one<{ id: string; provider_order_id: string; amount: number }>(existingSql[0], [...existingSql[1]]);
  if (open && toPaise(open.amount) !== paise) throw priceLocked();
  if (open) return respond(open.id, open.provider_order_id);

  const order = await gateway.createOrder(paise, "INR", o.receipt, { hostedGameId: String(o.gameId), ...(o.joinId ? { joinId: String(o.joinId) } : {}), reference: o.reference });
  const paymentId = randomUUID();
  try {
    await exec("insert into hosted_game_payments (id, game_id, join_id, provider_order_id, amount, currency, status, coupon_code, discount_amount) values ($1, $2, $3, $4, $5, 'INR', 'CREATED', $6, $7)",
      [paymentId, o.gameId, o.joinId, order.id, amount.toFixed(2), q.code, q.discount.toFixed(2)]);
    return respond(paymentId, order.id);
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    const again = await one<{ id: string; provider_order_id: string }>(existingSql[0], [...existingSql[1]]);
    if (!again) throw e;
    return respond(again.id, again.provider_order_id);
  }
}

/** The host pays for their own group once the admin has approved the game. */
export async function createHostedOrder(userId: string, id: number, coupon = ""): Promise<HostedPaymentOrder> {
  await expireHosted();
  const g = await one<Row>(`${SELECT} where g.id = $1`, [id]);
  if (!g || g.host_user_id !== userId) throw new ApiError("NOT_FOUND", "Game not found");
  if (g.status === "LIVE") throw new ApiError("BOOKING_NOT_PAYABLE", "This game is already paid and live");
  if (g.status === "EXPIRED" || (g.status === "AWAITING_PAYMENT" && g.pay_by && g.pay_by.getTime() < Date.now())) throw new ApiError("BOOKING_EXPIRED", "The payment window for this game has closed. Please create the game again.");
  if (g.status !== "AWAITING_PAYMENT") throw new ApiError("BOOKING_NOT_PAYABLE", "This game is not awaiting payment");
  return openOrder({ userId, gameId: g.id, joinId: null, reference: g.reference, receipt: g.reference, coupon, amount: g.amount, description: `${g.title} · ${venueName(g.venue_name)}` });
}

// ---------------------------------------------------------------------------------------------------------------------
// Joining a live game: choose seats, name every player, pay for them. Seats are held while the joiner pays.
// ---------------------------------------------------------------------------------------------------------------------
export const joinSchema = z.object({
  coupon: z.string().max(24).optional(),
  phone: z.string({ required_error: "Enter your mobile number" }).trim().regex(PHONE_RULE, "Enter a valid mobile number"),
  names: z.array(personName, { required_error: "Enter the players' names" }).min(1, "Add at least one player").max(MAX_SEATS_PER_JOIN, `You can book up to ${MAX_SEATS_PER_JOIN} seats at once`),
});

export async function startJoin(userId: string, id: number, input: z.infer<typeof joinSchema>): Promise<HostedPaymentOrder> {
  await expireHosted();
  const checked = checkNames(input.names, input.names.length);
  if (checked.error) throw fail("names", checked.error);
  const names = checked.names;

  const hold = await tx(async (c) => {
    const g = await one<{ host_user_id: string; status: string; total_spots: number; host_seats: number; price_per_person: number; reference: string; title: string; start_at: Date }>(
      `select g.host_user_id, g.status, g.total_spots - g.offline_seats as total_spots, g.host_seats, g.price_per_person, g.reference, g.title, ${START} as start_at from hosted_games g where g.id = $1 for update`, [id], c);
    if (!g || g.status !== "LIVE") throw new ApiError("NOT_FOUND", "Game not found");
    if (g.start_at.getTime() <= Date.now()) throw new ApiError("CONFLICT", "This game has already started");
    if (g.host_user_id === userId) throw new ApiError("CONFLICT", "You are the host of this game");
    // A new attempt replaces the user's own earlier unpaid hold (a late payment on it is refunded automatically).
    await exec("update hosted_game_joins set status = 'CANCELLED', updated_at = now() where game_id = $1 and user_id = $2 and status = 'PENDING_PAYMENT'", [id, userId], c);
    const t = (await one<{ confirmed: number; held: number }>(
      `select coalesce(sum(seats) filter (where status = 'CONFIRMED'), 0) as confirmed,
              coalesce(sum(seats) filter (where status = 'PENDING_PAYMENT' and hold_expires_at > now()), 0) as held
         from hosted_game_joins where game_id = $1`, [id], c))!;
    const left = seatsLeft(g.total_spots, g.host_seats, Number(t.confirmed), Number(t.held));
    if (names.length > left) throw new ApiError("SLOT_UNAVAILABLE", left === 0 ? "This game is full" : `Only ${left} ${left === 1 ? "spot is" : "spots are"} left in this game`);
    const amount = hostingAmount(g.price_per_person, names.length);
    const j = (await one<{ id: number }>(
      `insert into hosted_game_joins (game_id, user_id, phone, seats, names, price_per_person, amount, hold_expires_at)
       values ($1, $2, $3, $4, $5::jsonb, $6, $7, now() + make_interval(mins => $8)) returning id`,
      [id, userId, input.phone, names.length, JSON.stringify(names), g.price_per_person.toFixed(2), amount.toFixed(2), JOIN_HOLD_MINUTES], c))!;
    return { joinId: j.id, amount, reference: g.reference, title: g.title };
  });

  try {
    return await openOrder({ coupon: input.coupon, userId, gameId: id, joinId: hold.joinId, reference: hold.reference, receipt: `${hold.reference}-J${hold.joinId}`, amount: hold.amount,
      description: `${hold.title} · ${names.length} ${names.length === 1 ? "player" : "players"}` });
  } catch (e) {
    await exec("update hosted_game_joins set status = 'CANCELLED', updated_at = now() where id = $1 and status = 'PENDING_PAYMENT'", [hold.joinId]);
    throw e;
  }
}

/** A player cancels a paid booking. Allowed up to `min_advance_hours` before the game; refunded automatically. */
export async function cancelOwnJoin(userId: string, joinId: number): Promise<{ refunded: boolean }> {
  const s = await hostingSettings();
  const gameId = await tx(async (c) => {
    const j = await one<{ user_id: string; status: string; game_id: number; start_at: Date }>(
      `select j.user_id, j.status, j.game_id, ${START} as start_at from hosted_game_joins j join hosted_games g on g.id = j.game_id where j.id = $1 for update of j`, [joinId], c);
    if (!j || j.user_id !== userId) throw new ApiError("NOT_FOUND", "Booking not found");
    if (j.status !== "CONFIRMED") throw new ApiError("CONFLICT", "This booking is not active");
    if (j.start_at.getTime() < Date.now() + s.minAdvanceHours * 3_600_000) {
      throw new ApiError("CONFLICT", `Bookings can be cancelled up to ${s.minAdvanceHours} hours before the game. Please contact PlayNora support.`);
    }
    await exec("update hosted_game_joins set status = 'CANCELLED', updated_at = now() where id = $1", [joinId], c);
    await exec("update hosted_game_payments set status = 'REFUND_REQUIRED', failure_reason = 'Cancelled by the player', updated_at = now() where join_id = $1 and status = 'CAPTURED'", [joinId], c);
    return j.game_id;
  });
  const r = await refundRows("join_id = $1", [joinId]);
  await notifyJoinCancelled(joinId, gameId, "You cancelled this booking.", r.failed === 0);
  return { refunded: r.failed === 0 && r.refunded > 0 };
}

async function notifyJoinCancelled(joinId: number, gameId: number, why: string, refunded: boolean): Promise<void> {
  const j = await one<{ email: string; seats: number; amount: number }>("select u.email, j.seats, j.amount from hosted_game_joins j join users u on u.id = j.user_id where j.id = $1", [joinId]);
  const g = await one<Row>(`${SELECT} where g.id = $1`, [gameId]);
  if (!j || !g) return;
  await quietly(send(j.email, mail(`Booking cancelled: ${g.title}`, "Your booking was cancelled", `${why} ${refunded ? `${inr(j.amount)} is being refunded to your original payment method.` : "Your refund is being processed by the PlayNora team."}`,
    [["Game", g.title], ["When", when(g)], ["Venue", venueLine(g)], ["Seats", String(j.seats)]], { label: "Find another game", url: `${siteUrl()}/hosting` })));
}

// ---------------------------------------------------------------------------------------------------------------------
// Payment confirmation
// ---------------------------------------------------------------------------------------------------------------------
export type HostedSettle = "CONFIRMED" | "REFUND_REQUIRED" | "ALREADY_PROCESSED" | "UNKNOWN_ORDER";

/**
 * The single place where a captured hosting payment changes state (checkout verify AND webhook call it; row locks make it
 * idempotent). A host payment makes the game LIVE; a join payment confirms the seats. If that is no longer possible the money
 * is kept on record as REFUND_REQUIRED and refunded.
 */
export async function applyHostedCaptured(c: PoolClient, orderId: string, paymentId: string, amountPaise: number, currency: string, method: string | null): Promise<HostedSettle> {
  const p = await one<{ id: string; game_id: number; join_id: number | null; status: string; amount: number; currency: string }>(
    "select id, game_id, join_id, status, amount, currency from hosted_game_payments where provider_order_id = $1 for update", [orderId], c);
  if (!p) return "UNKNOWN_ORDER";
  if (p.status !== "CREATED") return "ALREADY_PROCESSED";
  const refund = (why: string) => exec(
    `update hosted_game_payments set provider_payment_id = $2, method = $3, captured_at = now(), updated_at = now(), status = 'REFUND_REQUIRED', failure_reason = $4 where id = $1`,
    [p.id, paymentId, method, why.slice(0, 250)], c);
  const capture = () => exec("update hosted_game_payments set provider_payment_id = $2, method = $3, captured_at = now(), updated_at = now(), status = 'CAPTURED' where id = $1", [p.id, paymentId, method], c);

  if (toPaise(p.amount) !== amountPaise || p.currency.toLowerCase() !== currency.toLowerCase()) {
    console.error(`Hosting amount mismatch on order ${orderId}: expected ${p.amount} ${p.currency}, got ${amountPaise} paise ${currency}`);
    await refund("Captured amount did not match the order");
    return "REFUND_REQUIRED";
  }
  const g = await one<{ status: string; upcoming: boolean; total_spots: number; host_seats: number }>(
    `select g.status, ${START} > now() as upcoming, g.total_spots - g.offline_seats as total_spots, g.host_seats from hosted_games g where g.id = $1 for update`, [p.game_id], c);

  if (p.join_id === null) {
    if (g && g.status === "AWAITING_PAYMENT" && g.upcoming) {
      await exec("update hosted_games set status = 'LIVE', paid_at = now(), updated_at = now() where id = $1", [p.game_id], c);
      await capture();
      return "CONFIRMED";
    }
    await refund(`Payment captured but the game could not go live (status ${g?.status ?? "missing"})`);
    console.error(`Hosting refund required: payment ${paymentId} captured for game ${p.game_id} in status ${g?.status}`);
    return "REFUND_REQUIRED";
  }

  const j = await one<{ status: string; seats: number }>("select status, seats from hosted_game_joins where id = $1 for update", [p.join_id], c);
  const t = (await one<{ confirmed: number; held: number }>(
    `select coalesce(sum(seats) filter (where status = 'CONFIRMED'), 0) as confirmed,
            coalesce(sum(seats) filter (where status = 'PENDING_PAYMENT' and hold_expires_at > now() and id <> $2), 0) as held
       from hosted_game_joins where game_id = $1`, [p.game_id, p.join_id], c))!;
  // A hold that lapsed while the user was paying is still honoured if the seats are free; a replaced/cancelled one is not.
  if (g && g.status === "LIVE" && g.upcoming && j && (j.status === "PENDING_PAYMENT" || j.status === "EXPIRED")
      && seatsLeft(g.total_spots, g.host_seats, Number(t.confirmed), Number(t.held)) >= j.seats) {
    await exec("update hosted_game_joins set status = 'CONFIRMED', confirmed_at = now(), updated_at = now() where id = $1", [p.join_id], c);
    await capture();
    return "CONFIRMED";
  }
  await refund(`Payment captured but the seats could not be confirmed (game ${g?.status ?? "missing"}, booking ${j?.status ?? "missing"})`);
  console.error(`Hosting refund required: payment ${paymentId} captured for join ${p.join_id}`);
  return "REFUND_REQUIRED";
}

export async function recordHostedFailure(c: PoolClient, orderId: string, reason: string | null): Promise<void> {
  await exec("update hosted_game_payments set failure_reason = $2, updated_at = now() where provider_order_id = $1 and status = 'CREATED'", [orderId, (reason ?? "Payment failed").slice(0, 250)], c);
}

/** Called after a hosting payment is applied (never inside the transaction): mails the people involved. */
export async function notifyHostedPaid(orderId: string): Promise<void> {
  const pay = await one<{ game_id: number; join_id: number | null }>("select game_id, join_id from hosted_game_payments where provider_order_id = $1", [orderId]);
  if (!pay) return;
  const g = await one<Row & { host_email: string }>(`${sel(", u.email as host_email", "join users u on u.id = g.host_user_id")} where g.id = $1`, [pay.game_id]);
  if (!g) return;
  const base: [string, string][] = [["Reference", g.reference], ["Game", g.title], ["Sport", g.sport_name], ["Venue", venueLine(g)], ["When", when(g)]];
  if (pay.join_id === null) {
    await quietly(
      send(g.host_email, mail(`Your game is live: ${g.title}`, "Payment received – your game is live!", "Your game now appears under Live games on PlayNora, and other players can join it.", [...base, ["Game size", `${g.total_spots} players (you booked ${g.host_seats})`]], { label: "View live games", url: `${siteUrl()}/hosting` })),
      send(await adminInbox(), mail(`Hosted game paid ${g.reference}`, "A hosted game is now live", `${g.host_name} paid ${inr(g.amount)} for ${g.title}.`, base, { label: "Open Hosting admin", url: `${siteUrl()}/admin/hosting` })),
    );
    return;
  }
  const j = await one<{ email: string; seats: number; names: string[]; amount: number; phone: string }>(
    "select u.email, j.seats, j.names, j.amount, j.phone from hosted_game_joins j join users u on u.id = j.user_id where j.id = $1", [pay.join_id]);
  if (!j) return;
  await quietly(
    send(j.email, mail(`You're in: ${g.title}`, "Booking confirmed!", "You've paid and your spots are confirmed.", [...base, ["Players", j.names.join(", ")], ["Paid", inr(j.amount)]], { label: "View game", url: `${siteUrl()}/hosting` })),
    send(g.host_email, mail(`${j.names.length} ${j.names.length === 1 ? "player" : "players"} joined ${g.title}`, "New players joined your game", `${j.names.join(", ")} joined (contact ${j.phone}). ${g.host_seats + g.offline_seats + Number(g.confirmed_seats)} of ${g.total_spots} spots are now taken.`, base)),
  );
}

export async function verifyHostedPayment(userId: string, r: { razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string }): Promise<HostedGame> {
  const owned = await one<{ game_id: number; join_id: number | null }>(
    `select p.game_id, p.join_id from hosted_game_payments p join hosted_games g on g.id = p.game_id left join hosted_game_joins j on j.id = p.join_id
      where p.provider_order_id = $1 and ((p.join_id is null and g.host_user_id = $2) or (p.join_id is not null and j.user_id = $2))`, [r.razorpayOrderId, userId]);
  if (!owned) throw new ApiError("NOT_FOUND", "Payment not found");
  if (!gateway.verifyPaymentSignature(r.razorpayOrderId, r.razorpayPaymentId, r.razorpaySignature)) {
    console.warn(`Invalid hosting payment signature for order ${r.razorpayOrderId}`);
    throw new ApiError("PAYMENT_VERIFICATION_FAILED", "Payment signature could not be verified");
  }
  let gp = await gateway.fetchPayment(r.razorpayPaymentId);
  if (gp.orderId !== r.razorpayOrderId) throw new ApiError("PAYMENT_VERIFICATION_FAILED", "Payment does not belong to this order");
  if (gp.status === "authorized") gp = await gateway.capturePayment(gp.id, gp.amountPaise, gp.currency);
  if (gp.status !== "captured") throw new ApiError("PAYMENT_VERIFICATION_FAILED", `Payment was not completed (status: ${gp.status})`);
  const result = await tx((c) => applyHostedCaptured(c, gp.orderId!, gp.id, gp.amountPaise, gp.currency, gp.method));
  if (result === "CONFIRMED") await notifyHostedPaid(gp.orderId!);
  if (result === "REFUND_REQUIRED") {
    await refundRows("provider_order_id = $1", [gp.orderId]); // best effort: the money goes straight back
    throw new ApiError("BOOKING_EXPIRED", owned.join_id === null
      ? "Your payment was received but the game could not be made live, so it is being refunded."
      : "Those seats were taken or the game closed while you were paying. Your payment is being refunded automatically.");
  }
  return owned.join_id === null ? getHostedForHost(userId, owned.game_id) : gameForViewer(userId, owned.game_id);
}

// ---------------------------------------------------------------------------------------------------------------------
// Refunds
// ---------------------------------------------------------------------------------------------------------------------
/** Refunds every REFUND_REQUIRED payment matching `where` through Razorpay (full amount). One failure does not stop the others. */
async function refundRows(where: string, args: unknown[]): Promise<{ refunded: number; failed: number }> {
  const list = await rows<{ id: string; game_id: number; provider_payment_id: string | null; amount: number }>(
    `select id, game_id, provider_payment_id, amount from hosted_game_payments where status = 'REFUND_REQUIRED' and ${where}`, args);
  let refunded = 0, failed = 0;
  for (const p of list) {
    if (!p.provider_payment_id) { failed++; continue; }
    try {
      const r = await gateway.refundPayment(p.provider_payment_id, toPaise(p.amount), { hostedGameId: String(p.game_id) });
      const n = await exec("update hosted_game_payments set status = 'REFUNDED', refund_id = $2, refunded_at = now(), updated_at = now() where id = $1 and status = 'REFUND_REQUIRED'", [p.id, r.id]);
      if (n === 0) console.error(`Hosting refund ${r.id} was issued for payment ${p.id} but the row was already updated`);
      refunded++;
    } catch (e) { failed++; console.error(`Hosting refund failed for payment ${p.id}`, e); }
  }
  return { refunded, failed };
}

/** Admin: refund everything on a game that is waiting for a refund (host and players). */
export async function refundHosted(id: number): Promise<{ refunded: number; failed: number }> {
  const r = await refundRows("game_id = $1", [id]);
  if (r.refunded + r.failed === 0) throw new ApiError("CONFLICT", "There is no payment waiting for a refund on this game");
  if (r.refunded === 0) throw new ApiError("PAYMENT_GATEWAY_ERROR", "Razorpay did not accept the refund. Please try again or refund from the Razorpay dashboard.");
  return r;
}

// ---------------------------------------------------------------------------------------------------------------------
// Admin: requests
// ---------------------------------------------------------------------------------------------------------------------
const ADMIN_SEL = sel(
  ", u.email as host_email, pay.status as pay_status, pay.provider_payment_id as pay_pid, pay.amount as pay_amount",
  `join users u on u.id = g.host_user_id left join lateral (select status, provider_payment_id, amount from hosted_game_payments hp where hp.game_id = g.id and hp.join_id is null order by hp.created_at desc limit 1) pay on true`,
);

export async function adminListHosted(q: { status?: string; search?: string; page: number; pageSize: number }): Promise<AdminHostedPage> {
  await expireHosted();
  const where: string[] = [];
  const args: unknown[] = [];
  if (q.status && q.status !== "ALL") { args.push(q.status); where.push(`g.status = $${args.length}`); }
  const term = (q.search ?? "").trim().slice(0, 80);
  if (term) {
    args.push(`%${term.toLowerCase().replace(/[!%_]/g, (m) => `!${m}`)}%`);
    where.push(`(lower(g.title) like $${args.length} escape '!' or lower(g.reference) like $${args.length} escape '!' or lower(g.host_name) like $${args.length} escape '!' or lower(u.email) like $${args.length} escape '!' or lower(v.name) like $${args.length} escape '!')`);
  }
  const clause = where.length ? ` where ${where.join(" and ")}` : "";
  const pageSize = Math.min(Math.max(q.pageSize, 1), 50);
  const page = Math.max(q.page, 1);
  const total = (await one<{ n: number }>(`select count(*) as n from hosted_games g join venues v on v.id = g.venue_id join users u on u.id = g.host_user_id${clause}`, args))!.n;
  const list = await rows<AdminRow>(`${ADMIN_SEL}${clause} order by (g.status = 'PENDING_APPROVAL') desc, g.created_at desc limit ${pageSize} offset ${(page - 1) * pageSize}`, args);
  const joins = list.length ? await rows<{ id: number; game_id: number; phone: string; seats: number; names: string[]; amount: number; status: string; pay_status: string | null }>(
    `select j.id, j.game_id, j.phone, j.seats, j.names, j.amount, j.status,
            (select p.status from hosted_game_payments p where p.join_id = j.id order by p.created_at desc limit 1) as pay_status
       from hosted_game_joins j where j.game_id = any($1::bigint[]) and j.status in ('CONFIRMED', 'CANCELLED') order by j.created_at`, [list.map((r) => r.id)]) : [];
  const counts: Record<string, number> = {};
  for (const r of await rows<{ status: string; n: number }>("select status, count(*) as n from hosted_games group by status")) counts[r.status] = r.n;
  const items: AdminHostedGame[] = list.map((r) => ({
    ...toDto(r, null, 0, true), hostEmail: r.host_email,
    payment: r.pay_status ? { status: r.pay_status, providerPaymentId: r.pay_pid, amount: r.pay_amount ?? 0 } : null,
    joins: joins.filter((j) => j.game_id === r.id).map((j) => ({ id: String(j.id), phone: j.phone, seats: j.seats, names: j.names, amount: j.amount, status: j.status, payment: j.pay_status })),
    decidedAt: r.decided_at ? r.decided_at.toISOString() : null,
  }));
  return { items, total, page, pageSize, counts };
}

async function hostEmailOf(g: Row): Promise<string | null> {
  return (await one<{ email: string }>("select email from users where id = $1", [g.host_user_id]))?.email ?? null;
}
const payUrl = (id: number) => `${siteUrl()}/hosting/pay/${id}`;
const IST = { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true } as const;

export async function approveHosted(id: number, adminId: string, note?: string): Promise<{ game: HostedGame; emailSent: boolean }> {
  const s = await hostingSettings();
  const outcome = await tx(async (c) => {
    const g = await one<Row>("select * from hosted_games where id = $1 for update", [id], c);
    if (!g) throw new ApiError("NOT_FOUND", "Request not found");
    if (g.status !== "PENDING_APPROVAL") throw new ApiError("CONFLICT", "This request has already been handled");
    const now = new Date();
    const start = gameStart(g.game_date, g.start_time);
    const deadline = payDeadline(now, s.paymentWindowHours, start);
    if (!isPayable(now, deadline)) {
      await exec("update hosted_games set status = 'EXPIRED', updated_at = now() where id = $1", [id], c);
      return "TOO_LATE" as const;
    }
    await courtLock(c, g.venue_id, g.sport_id);
    const courts = (await one<{ courts: number }>("select courts from hosting_sports where venue_id = $1 and sport_id = $2", [g.venue_id, g.sport_id], c))?.courts ?? 1;
    if ((await courtsInUse(c, g.venue_id, g.sport_id, start, gameEnd(g.game_date, g.start_time, g.duration_minutes), id)) >= courts) {
      throw new ApiError("SLOT_UNAVAILABLE", "Another hosted game already holds this venue at that time. Reject this request or cancel the other game first.");
    }
    await exec(`update hosted_games set status = 'AWAITING_PAYMENT', pay_by = $2, decided_by = $3, decided_at = now(), admin_note = $4, updated_at = now() where id = $1`,
      [id, deadline, adminId, note?.trim() ? note.trim().slice(0, 300) : null], c);
    return "OK" as const;
  });
  if (outcome === "TOO_LATE") throw new ApiError("CONFLICT", "This game starts too soon to leave time for payment, so the request was expired.");

  const g = (await one<Row>(`${SELECT} where g.id = $1`, [id]))!;
  const to = await hostEmailOf(g);
  const by = g.pay_by ? g.pay_by.toLocaleString("en-IN", IST) : "";
  const emailSent = to ? await send(to, mail(`Approved – pay to confirm ${g.title}`, "Your hosting request is approved!",
    `Good news, ${firstName(g.host_name)}! Pay ${inr(g.amount)} to confirm your booking and make the game live for other players.`,
    [["Reference", g.reference], ["Game", g.title], ["Venue", venueLine(g)], ["When", when(g)], ["Your group", `${g.host_seats} ${g.host_seats === 1 ? "player" : "players"}`], ["Amount", `${inr(g.price_per_person)} × ${g.host_seats} = ${inr(g.amount)}`], ["Pay before", `${by} IST`], ...(g.admin_note ? [["Note from PlayNora", g.admin_note] as [string, string]] : [])],
    { label: `Pay ${inr(g.amount)} now`, url: payUrl(g.id) },
    "If you do not pay before the deadline the request expires and the venue is released. Payments are processed securely by Razorpay.")) : false;
  return { game: toDto(g, null, 0, true), emailSent };
}

export async function rejectHosted(id: number, adminId: string, reason: string): Promise<HostedGame> {
  const n = await exec("update hosted_games set status = 'REJECTED', decided_by = $2, decided_at = now(), admin_note = $3, updated_at = now() where id = $1 and status = 'PENDING_APPROVAL'", [id, adminId, reason.trim().slice(0, 300)]);
  if (n === 0) throw new ApiError("CONFLICT", "This request has already been handled");
  const g = (await one<Row>(`${SELECT} where g.id = $1`, [id]))!;
  const to = await hostEmailOf(g);
  if (to) await quietly(send(to, mail(`Update on your hosting request ${g.reference}`, "We couldn't approve your request", "Unfortunately PlayNora can't host this game. You have not been charged.", [["Reference", g.reference], ["Game", g.title], ["When", when(g)], ["Reason", g.admin_note ?? ""]], { label: "Try another slot or venue", url: `${siteUrl()}/hosting` })));
  return toDto(g, null, 0, true);
}

/** Admin cancels a request or a live game. Every captured payment (host and players) is flagged and refunded automatically. */
export async function cancelHostedByAdmin(id: number, adminId: string, reason: string): Promise<HostedGame> {
  const affected = await tx(async (c) => {
    const g = await one<{ status: HostedStatus }>("select status from hosted_games where id = $1 for update", [id], c);
    if (!g) throw new ApiError("NOT_FOUND", "Game not found");
    if (!["PENDING_APPROVAL", "AWAITING_PAYMENT", "LIVE"].includes(g.status)) throw new ApiError("CONFLICT", "This game can no longer be cancelled");
    const players = await rows<{ email: string }>("select distinct u.email from hosted_game_joins j join users u on u.id = j.user_id where j.game_id = $1 and j.status = 'CONFIRMED'", [id], c);
    await exec("update hosted_games set status = 'CANCELLED', decided_by = $2, decided_at = now(), admin_note = $3, updated_at = now() where id = $1", [id, adminId, reason.trim().slice(0, 300)], c);
    await exec("update hosted_game_joins set status = 'CANCELLED', updated_at = now() where game_id = $1 and status in ('PENDING_PAYMENT', 'CONFIRMED')", [id], c);
    const refundDue = (await exec("update hosted_game_payments set status = 'REFUND_REQUIRED', failure_reason = 'Game cancelled by PlayNora', updated_at = now() where game_id = $1 and status = 'CAPTURED'", [id], c)) > 0;
    return { players: players.map((p) => p.email), refundDue };
  });
  const refunds = affected.refundDue ? await refundRows("game_id = $1", [id]) : { refunded: 0, failed: 0 };
  const g = (await one<Row>(`${SELECT} where g.id = $1`, [id]))!;
  const to = await hostEmailOf(g);
  const details: [string, string][] = [["Game", g.title], ["When", when(g)], ["Venue", venueLine(g)], ["Reason", g.admin_note ?? ""]];
  const refundNote = refunds.failed > 0 ? "Your refund is being processed by the PlayNora team." : "Your payment is being refunded to your original payment method.";
  await quietly(
    to ? send(to, mail(`Game cancelled: ${g.title}`, "Your game was cancelled", affected.refundDue ? `PlayNora had to cancel this game. ${refundNote}` : "PlayNora had to cancel this game. You have not been charged.", details)) : Promise.resolve(),
    ...affected.players.map((e) => send(e, mail(`Game cancelled: ${g.title}`, "A game you booked was cancelled", `The game was cancelled. ${refundNote}`, details, { label: "Find another game", url: `${siteUrl()}/hosting` }))),
  );
  return toDto(g, null, 0, true);
}

/** Admin removes one player booking from a live game and refunds it. */
export async function cancelJoinByAdmin(joinId: number, reason: string): Promise<{ refunded: boolean }> {
  const gameId = await tx(async (c) => {
    const j = await one<{ status: string; game_id: number }>("select status, game_id from hosted_game_joins where id = $1 for update", [joinId], c);
    if (!j) throw new ApiError("NOT_FOUND", "Booking not found");
    if (j.status !== "CONFIRMED") throw new ApiError("CONFLICT", "This booking is not active");
    await exec("update hosted_game_joins set status = 'CANCELLED', updated_at = now() where id = $1", [joinId], c);
    await exec("update hosted_game_payments set status = 'REFUND_REQUIRED', failure_reason = $2, updated_at = now() where join_id = $1 and status = 'CAPTURED'", [joinId, `Cancelled by PlayNora: ${reason}`.slice(0, 250)], c);
    return j.game_id;
  });
  const r = await refundRows("join_id = $1", [joinId]);
  await notifyJoinCancelled(joinId, gameId, `PlayNora cancelled this booking: ${reason}.`, r.failed === 0);
  return { refunded: r.failed === 0 && r.refunded > 0 };
}

// ---------------------------------------------------------------------------------------------------------------------
// Admin: what users may host (players, courts, slots and per-person prices)
// ---------------------------------------------------------------------------------------------------------------------
export async function adminHostingConfig(): Promise<HostingConfigRow[]> {
  const list = await rows<{ venue_id: number; venue_name: string; sport_id: number; sport_name: string; configured: boolean; active: boolean; min_players: number; max_players: number; courts: number; start_time: string; end_time: string; venue_open: string; venue_close: string }>(
    `select v.id as venue_id, v.name as venue_name, s.id as sport_id, s.name as sport_name, hs.venue_id is not null as configured,
            coalesce(hs.start_time, v.open_time) as start_time, coalesce(hs.end_time, v.close_time) as end_time, v.open_time as venue_open, v.close_time as venue_close,
            coalesce(hs.active, false) as active, coalesce(hs.min_players, 2) as min_players, coalesce(hs.max_players, 10) as max_players, coalesce(hs.courts, 1) as courts
       from venue_sports vs join venues v on v.id = vs.venue_id join sports s on s.id = vs.sport_id
       left join hosting_sports hs on hs.venue_id = vs.venue_id and hs.sport_id = vs.sport_id
      where v.status = 'ACTIVE' order by v.name, s.id`);
  const prices = await rows<{ venue_id: number; sport_id: number; players: number; price_per_person: number; active: boolean }>(
    "select venue_id, sport_id, players, price_per_person, active from hosting_player_prices order by players");
  return list.map((r) => ({
    venueId: r.venue_id, venueName: r.venue_name, sportId: r.sport_id, sportName: r.sport_name, configured: r.configured, enabled: r.active,
    minPlayers: r.min_players, maxPlayers: r.max_players, courts: r.courts,
    startTime: hm(r.start_time), endTime: hm(r.end_time), venueOpen: hm(r.venue_open), venueClose: hm(r.venue_close),
    prices: prices.filter((x) => x.venue_id === r.venue_id && x.sport_id === r.sport_id).map((x) => ({ players: x.players, pricePerPerson: x.price_per_person, active: x.active })),
  }));
}

export const sportConfigSchema = z.object({
  venueId: z.number().int().positive(), sportId: z.number().int().positive(), enabled: z.boolean().default(true),
  minPlayers: z.number({ required_error: "Enter the minimum players" }).int().min(2, "At least 2 players"),
  maxPlayers: z.number({ required_error: "Enter the maximum players" }).int().max(100, "At most 100 players"),
  courts: z.number().int().min(1, "At least 1 court").max(20, "At most 20 courts").default(1),
  /** The window users can pick start and end times in (HH:MM). End 00:00 = midnight. */
  startTime: z.string({ required_error: "Choose the first start time" }).regex(TIME_RE, "Choose a valid start time"),
  endTime: z.string({ required_error: "Choose the last end time" }).regex(TIME_RE, "Choose a valid end time"),
}).refine((v) => v.maxPlayers >= v.minPlayers, { message: "Maximum must be at least the minimum", path: ["maxPlayers"] });

export async function saveSportConfig(p: z.infer<typeof sportConfigSchema>): Promise<void> {
  const v = await one<{ open_time: string; close_time: string }>(
    "select v.open_time, v.close_time from venue_sports vs join venues v on v.id = vs.venue_id where vs.venue_id = $1 and vs.sport_id = $2", [p.venueId, p.sportId]);
  if (!v) throw new ApiError("NOT_FOUND", "This venue does not offer that sport");
  if (toMinutes(p.startTime) % START_STEP_MINUTES !== 0) throw fail("startTime", "Choose a time on the hour or half hour");
  if (closeMinutes(p.endTime) % START_STEP_MINUTES !== 0) throw fail("endTime", "Choose a time on the hour or half hour");
  if (gameMinutes(p.startTime, p.endTime) < MIN_GAME_MINUTES) throw fail("endTime", "The end time must be at least 1 hour after the start time");
  if (!fitsOpeningHours(hm(v.open_time), hm(v.close_time), p.startTime, gameMinutes(p.startTime, p.endTime))) {
    throw fail("startTime", `Times must stay inside the venue's opening hours (${label(v.open_time)} – ${label(v.close_time)})`);
  }
  await exec(
    `insert into hosting_sports (venue_id, sport_id, min_players, max_players, courts, active, start_time, end_time) values ($1, $2, $3, $4, $5, $6, $7, $8)
     on conflict (venue_id, sport_id) do update set min_players = excluded.min_players, max_players = excluded.max_players, courts = excluded.courts, active = excluded.active,
       start_time = excluded.start_time, end_time = excluded.end_time, updated_at = now()`,
    [p.venueId, p.sportId, p.minPlayers, p.maxPlayers, p.courts, p.enabled, p.startTime, p.endTime]);
}

/** One row of "players -> price per person (for one hour)". `previousPlayers` moves an existing row to a new player count. */
export const priceSchema = z.object({
  venueId: z.number().int().positive(), sportId: z.number().int().positive(),
  players: z.number({ required_error: "Choose the number of players" }).int().min(2, "At least 2 players").max(100, "At most 100 players"),
  previousPlayers: z.number().int().min(2).max(100).optional(),
  pricePerPerson: z.number({ required_error: "Enter a price" }).min(1, "Price must be at least ₹1").max(100000, "Price is too high"),
  active: z.boolean().default(true),
});

export async function savePlayerPrice(p: z.infer<typeof priceSchema>): Promise<void> {
  const cfg = await one<{ min_players: number; max_players: number }>("select min_players, max_players from hosting_sports where venue_id = $1 and sport_id = $2", [p.venueId, p.sportId]);
  if (!cfg) throw fail("players", "Save the min / max players for this sport first");
  if (p.players < cfg.min_players || p.players > cfg.max_players) throw fail("players", `Choose between ${cfg.min_players} and ${cfg.max_players} players`);
  const price = p.pricePerPerson.toFixed(2);
  await tx(async (c) => {
    if (p.previousPlayers !== undefined && p.previousPlayers !== p.players) {
      const n = await exec("update hosting_player_prices set players = $4, price_per_person = $5, active = $6, updated_at = now() where venue_id = $1 and sport_id = $2 and players = $3",
        [p.venueId, p.sportId, p.previousPlayers, p.players, price, p.active], c).catch((e) => { if (isUniqueViolation(e)) throw fail("players", `${p.players} players already has a price`); throw e; });
      if (n === 0) throw new ApiError("NOT_FOUND", "This price row no longer exists. Refresh the page.");
      return;
    }
    await exec(
      `insert into hosting_player_prices (venue_id, sport_id, players, price_per_person, active) values ($1, $2, $3, $4, $5)
       on conflict (venue_id, sport_id, players) do update set price_per_person = excluded.price_per_person, active = excluded.active, updated_at = now()`,
      [p.venueId, p.sportId, p.players, price, p.active], c);
  });
}

/** Games that already exist keep their own copy of the price, so deleting a row never changes them. */
export async function deletePlayerPrice(venueId: number, sportId: number, players: number): Promise<void> {
  const n = await exec("delete from hosting_player_prices where venue_id = $1 and sport_id = $2 and players = $3", [venueId, sportId, players]);
  if (n === 0) throw new ApiError("NOT_FOUND", "Price row not found");
}

/** Fills one row per player count from min to max: price per person = what the venue charges for an hour / players, rounded up. */
export const fillSchema = z.object({
  venueId: z.number().int().positive(), sportId: z.number().int().positive(),
  venueTotal: z.number({ required_error: "Enter the venue price per hour" }).min(1, "Price must be at least ₹1").max(1_000_000, "Price is too high"),
});

export async function fillPlayerPrices(p: z.infer<typeof fillSchema>): Promise<void> {
  const cfg = await one<{ min_players: number; max_players: number }>("select min_players, max_players from hosting_sports where venue_id = $1 and sport_id = $2", [p.venueId, p.sportId]);
  if (!cfg) throw fail("venueTotal", "Save the min / max players for this sport first");
  await tx(async (c) => {
    for (let n = cfg.min_players; n <= cfg.max_players; n++) {
      await exec(
        `insert into hosting_player_prices (venue_id, sport_id, players, price_per_person, active) values ($1, $2, $3, $4, true)
         on conflict (venue_id, sport_id, players) do update set price_per_person = excluded.price_per_person, updated_at = now()`,
        [p.venueId, p.sportId, n, splitPrice(p.venueTotal, n).toFixed(2)], c);
    }
  });
}
