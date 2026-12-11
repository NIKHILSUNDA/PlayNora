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
import { allowedPlayerCounts, buildBlock, endTime, HOSTING_LEVELS, MAX_SEATS_PER_JOIN, perPersonPrice, TIME_RE } from "../lib/hosting";
import type {
  AdminHostedGame, AdminHostedPage, CreateHostedInput, HostedGame, HostedPaymentOrder, HostedStatus, HostingConfigRow, HostingOptions,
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
  host_seats: number; host_players: string[]; price_per_person: number; amount: number; status: HostedStatus; admin_note: string | null;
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
    pricePerPerson: r.price_per_person, totalSpots: r.total_spots, joined: r.host_seats + confirmed,
    spotsLeft: seatsLeft(r.total_spots, r.host_seats, confirmed, Number(r.held_seats)),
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
  const list = await rows<{ venue_id: number; name: string; location: string; image: string; sport_id: number; sport: string; min_players: number; max_players: number; target_price: number; disabled_counts: number[]; slot_id: number; start_time: string; duration_minutes: number }>(
    `select v.id as venue_id, v.name, v.location, v.image, s.id as sport_id, s.name as sport, hs.min_players, hs.max_players, hs.target_price, hs.disabled_counts,
            sl.id as slot_id, sl.start_time, sl.duration_minutes
       from hosting_sports hs
       join venues v on v.id = hs.venue_id and v.status = 'ACTIVE'
       join sports s on s.id = hs.sport_id and s.status = 'ACTIVE'
       join venue_sports vs on vs.venue_id = hs.venue_id and vs.sport_id = hs.sport_id
       join hosting_slots sl on sl.venue_id = hs.venue_id and sl.sport_id = hs.sport_id and sl.active
      where hs.active and hs.target_price is not null order by v.name, s.id, sl.start_time`);
  const venues = new Map<number, HostingOptions["venues"][number]>();
  for (const r of list) {
    const v = venues.get(r.venue_id) ?? { id: r.venue_id, name: r.name, location: r.location, image: r.image, sports: [] };
    let sp = v.sports.find((x) => x.id === r.sport_id);
    if (!sp) { sp = { id: r.sport_id, name: r.sport, minPlayers: r.min_players, maxPlayers: r.max_players, targetPrice: r.target_price, disabledCounts: r.disabled_counts ?? [], slots: [] }; v.sports.push(sp); }
    const start = hm(r.start_time);
    sp.slots.push({ id: r.slot_id, start, end: endTime(start, r.duration_minutes), durationMinutes: r.duration_minutes });
    venues.set(r.venue_id, v);
  }
  return { ...base, venues: [...venues.values()] };
}

/** Slot ids that are already fully taken on `date` (every court is held by another hosted game), so the form can grey them out. */
export async function hostingAvailability(venueId: number, sportId: number, date: string): Promise<{ fullSlotIds: number[] }> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw fail("date", "Choose a valid date");
  const r = await rows<{ id: number }>(
    `select sl.id from hosting_slots sl join hosting_sports hs on hs.venue_id = sl.venue_id and hs.sport_id = sl.sport_id
      where sl.venue_id = $1 and sl.sport_id = $2 and sl.active
        and (select count(*) from hosted_games g where g.venue_id = sl.venue_id and g.sport_id = sl.sport_id and g.status in ('AWAITING_PAYMENT', 'LIVE')
               and ${START} < (($3::date + sl.start_time + make_interval(mins => sl.duration_minutes)) at time zone 'Asia/Kolkata')
               and ${END} > (($3::date + sl.start_time) at time zone 'Asia/Kolkata')) >= hs.courts`, [venueId, sportId, date]);
  return { fullSlotIds: r.map((x) => x.id) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Create a request
// ---------------------------------------------------------------------------------------------------------------------
const personName = z.string({ required_error: "Enter a name" }).trim().min(2, "Enter a name of 2+ characters").max(60, "Names can be up to 60 characters");

export const createHostedSchema = z.object({
  venueId: z.number({ required_error: "Choose a venue" }).int().positive(),
  sportId: z.number({ required_error: "Choose a sport" }).int().positive(),
  slotIds: z.array(z.number().int().positive(), { required_error: "Choose a time slot" }).min(1, "Choose at least one time slot").max(12, "Too many time slots"),
  date: z.string({ required_error: "Choose a date" }).regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid date"),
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

  // Everything about the game (time, length, price, allowed players) comes from the admin's setup, never from the client.
  // Several slots are allowed when they run back-to-back: they become one game (first start, total length). The price is
  // the sport's target price (per hour) scaled to the game's length and divided by the number of players in the game.
  const slotIds = [...new Set(input.slotIds)];
  const found = await rows<{ id: number; start_time: string; duration_minutes: number; min_players: number; max_players: number; courts: number; target_price: number; disabled_counts: number[] }>(
    `select sl.id, sl.start_time, sl.duration_minutes, hs.min_players, hs.max_players, hs.courts, hs.target_price, hs.disabled_counts
       from hosting_slots sl
       join hosting_sports hs on hs.venue_id = sl.venue_id and hs.sport_id = sl.sport_id and hs.active and hs.target_price is not null
       join venues v on v.id = sl.venue_id and v.status = 'ACTIVE'
       join sports s on s.id = sl.sport_id and s.status = 'ACTIVE'
       join venue_sports vs on vs.venue_id = sl.venue_id and vs.sport_id = sl.sport_id
      where sl.id = any($1::bigint[]) and sl.venue_id = $2 and sl.sport_id = $3 and sl.active`, [slotIds, input.venueId, input.sportId]);
  if (found.length !== slotIds.length) throw fail("slotIds", "A chosen time slot is not available for hosting");
  const built = buildBlock(found.map((r) => ({ id: r.id, start: hm(r.start_time), durationMinutes: r.duration_minutes })));
  if (!built.block) throw fail("slotIds", built.error ?? "Choose valid time slots");
  const block = built.block;
  const startTime = block.start;
  const slot = { min_players: found[0].min_players, max_players: found[0].max_players, courts: found[0].courts, duration_minutes: block.durationMinutes,
    target_price: found[0].target_price, disabled_counts: found[0].disabled_counts ?? [] };

  const bad = checkHostWindow({ date: input.date, startTime }, s);
  if (bad) throw fail(bad.field, bad.message);
  const cap = checkCapacity(input.totalSpots, slot.min_players, slot.max_players);
  if (cap) throw fail(cap.field, cap.message);
  if (!allowedPlayerCounts(slot.min_players, slot.max_players, slot.disabled_counts).includes(input.totalSpots)) throw fail("totalSpots", `${input.totalSpots} players is not available for this game. Please choose another number of players.`);
  // Price per person = target price (scaled to the game length) / players in the game, rounded up to whole rupees.
  const pricePerPerson = perPersonPrice(slot.target_price, slot.duration_minutes, input.totalSpots);
  if (pricePerPerson <= 0) throw fail("totalSpots", "This game cannot be priced right now. Please try again later.");
  const seats = input.players.length;
  if (seats > input.totalSpots) throw fail("players", `Your group (${seats}) is bigger than the game (${input.totalSpots} players)`);
  const names = checkNames(input.players, seats);
  if (names.error) throw fail("players", names.error);

  const open = await one<{ n: number }>("select count(*) as n from hosted_games where host_user_id = $1 and status in ('PENDING_APPROVAL', 'AWAITING_PAYMENT')", [userId]);
  if (open!.n >= MAX_OPEN_REQUESTS) throw new ApiError("CONFLICT", `You already have ${MAX_OPEN_REQUESTS} requests in progress. Finish or cancel one before creating another.`);

  const start = gameStart(input.date, startTime);
  const end = gameEnd(input.date, startTime, slot.duration_minutes);
  if ((await courtsInUse(undefined, input.venueId, input.sportId, start, end)) >= slot.courts) {
    throw new ApiError("SLOT_UNAVAILABLE", "One of the chosen slots is already taken on that date. Please pick other slots or another date.");
  }

  const amount = hostingAmount(pricePerPerson, seats);
  let id = 0;
  for (let attempt = 0; attempt < 4 && !id; attempt++) {
    try {
      id = (await one<{ id: number }>(
        `insert into hosted_games (reference, host_user_id, venue_id, sport_id, slot_id, title, description, level, game_date, start_time, duration_minutes,
                                   total_spots, host_name, host_phone, host_seats, host_players, price_per_person, amount)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::jsonb, $17, $18) returning id`,
        [newRef(), userId, input.venueId, input.sportId, block.ids[0], input.title, input.description, input.level, input.date, startTime, slot.duration_minutes,
         input.totalSpots, names.names[0], input.hostPhone, seats, JSON.stringify(names.names), pricePerPerson.toFixed(2), amount.toFixed(2)]))!.id;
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
async function openOrder(o: { userId: string; gameId: number; joinId: number | null; reference: string; receipt: string; amount: number; description: string }): Promise<HostedPaymentOrder> {
  const user = await one<{ full_name: string; email: string }>("select full_name, email from users where id = $1", [o.userId]);
  if (!user) throw new ApiError("UNAUTHORIZED", "Account not found");
  const paise = toPaise(o.amount);
  const respond = (paymentId: string, orderId: string): HostedPaymentOrder => ({
    paymentId, orderId, keyId: gateway.keyId(), amount: paise, currency: "INR", gameId: String(o.gameId), ...(o.joinId ? { joinId: String(o.joinId) } : {}),
    reference: o.reference, testMode: gateway.isTestMode(), customerName: user.full_name, customerEmail: user.email, description: o.description,
  });
  const existingSql = o.joinId === null
    ? ["select id, provider_order_id from hosted_game_payments where game_id = $1 and join_id is null and status = 'CREATED'", [o.gameId]] as const
    : ["select id, provider_order_id from hosted_game_payments where join_id = $1 and status = 'CREATED'", [o.joinId]] as const;
  const open = await one<{ id: string; provider_order_id: string }>(existingSql[0], [...existingSql[1]]);
  if (open) return respond(open.id, open.provider_order_id);

  const order = await gateway.createOrder(paise, "INR", o.receipt, { hostedGameId: String(o.gameId), ...(o.joinId ? { joinId: String(o.joinId) } : {}), reference: o.reference });
  const paymentId = randomUUID();
  try {
    await exec("insert into hosted_game_payments (id, game_id, join_id, provider_order_id, amount, currency, status) values ($1, $2, $3, $4, $5, 'INR', 'CREATED')",
      [paymentId, o.gameId, o.joinId, order.id, o.amount.toFixed(2)]);
    return respond(paymentId, order.id);
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    const again = await one<{ id: string; provider_order_id: string }>(existingSql[0], [...existingSql[1]]);
    if (!again) throw e;
    return respond(again.id, again.provider_order_id);
  }
}

/** The host pays for their own group once the admin has approved the game. */
export async function createHostedOrder(userId: string, id: number): Promise<HostedPaymentOrder> {
  await expireHosted();
  const g = await one<Row>(`${SELECT} where g.id = $1`, [id]);
  if (!g || g.host_user_id !== userId) throw new ApiError("NOT_FOUND", "Game not found");
  if (g.status === "LIVE") throw new ApiError("BOOKING_NOT_PAYABLE", "This game is already paid and live");
  if (g.status === "EXPIRED" || (g.status === "AWAITING_PAYMENT" && g.pay_by && g.pay_by.getTime() < Date.now())) throw new ApiError("BOOKING_EXPIRED", "The payment window for this game has closed. Please create the game again.");
  if (g.status !== "AWAITING_PAYMENT") throw new ApiError("BOOKING_NOT_PAYABLE", "This game is not awaiting payment");
  return openOrder({ userId, gameId: g.id, joinId: null, reference: g.reference, receipt: g.reference, amount: g.amount, description: `${g.title} · ${venueName(g.venue_name)}` });
}

// ---------------------------------------------------------------------------------------------------------------------
// Joining a live game: choose seats, name every player, pay for them. Seats are held while the joiner pays.
// ---------------------------------------------------------------------------------------------------------------------
export const joinSchema = z.object({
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
      `select g.host_user_id, g.status, g.total_spots, g.host_seats, g.price_per_person, g.reference, g.title, ${START} as start_at from hosted_games g where g.id = $1 for update`, [id], c);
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
    return await openOrder({ userId, gameId: id, joinId: hold.joinId, reference: hold.reference, receipt: `${hold.reference}-J${hold.joinId}`, amount: hold.amount,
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
    `select g.status, ${START} > now() as upcoming, g.total_spots, g.host_seats from hosted_games g where g.id = $1 for update`, [p.game_id], c);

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
    send(g.host_email, mail(`${j.names.length} ${j.names.length === 1 ? "player" : "players"} joined ${g.title}`, "New players joined your game", `${j.names.join(", ")} joined (contact ${j.phone}). ${g.host_seats + Number(g.confirmed_seats)} of ${g.total_spots} spots are now taken.`, base)),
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
// Admin: what users may host (players, courts, target price and time slots)
// ---------------------------------------------------------------------------------------------------------------------
export async function adminHostingConfig(): Promise<HostingConfigRow[]> {
  const list = await rows<{ venue_id: number; venue_name: string; sport_id: number; sport_name: string; configured: boolean; active: boolean; min_players: number; max_players: number; courts: number; target_price: number | null; disabled_counts: number[] }>(
    `select v.id as venue_id, v.name as venue_name, s.id as sport_id, s.name as sport_name, hs.venue_id is not null as configured,
            coalesce(hs.active, false) as active, coalesce(hs.min_players, 2) as min_players, coalesce(hs.max_players, 10) as max_players, coalesce(hs.courts, 1) as courts,
            hs.target_price, coalesce(hs.disabled_counts, '{}') as disabled_counts
       from venue_sports vs join venues v on v.id = vs.venue_id join sports s on s.id = vs.sport_id
       left join hosting_sports hs on hs.venue_id = vs.venue_id and hs.sport_id = vs.sport_id
      where v.status = 'ACTIVE' order by v.name, s.id`);
  const slots = await rows<{ id: number; venue_id: number; sport_id: number; start_time: string; duration_minutes: number; active: boolean }>(
    "select id, venue_id, sport_id, start_time, duration_minutes, active from hosting_slots order by start_time");
  return list.map((r) => ({
    venueId: r.venue_id, venueName: r.venue_name, sportId: r.sport_id, sportName: r.sport_name, configured: r.configured, enabled: r.active,
    minPlayers: r.min_players, maxPlayers: r.max_players, courts: r.courts, targetPrice: r.target_price, disabledCounts: r.disabled_counts ?? [],
    slots: slots.filter((x) => x.venue_id === r.venue_id && x.sport_id === r.sport_id).map((x) => {
      const start = hm(x.start_time);
      return { id: x.id, startTime: start, endTime: endTime(start, x.duration_minutes), durationMinutes: x.duration_minutes, active: x.active };
    }),
  }));
}

export const sportConfigSchema = z.object({
  venueId: z.number().int().positive(), sportId: z.number().int().positive(), enabled: z.boolean().default(true),
  minPlayers: z.number({ required_error: "Enter the minimum players" }).int().min(2, "At least 2 players"),
  maxPlayers: z.number({ required_error: "Enter the maximum players" }).int().max(100, "At most 100 players"),
  courts: z.number().int().min(1, "At least 1 court").max(20, "At most 20 courts").default(1),
  /** Total to collect for a game of ONE hour. Required to switch hosting on. */
  targetPrice: z.number({ invalid_type_error: "Enter the target price" }).min(1, "Target price must be at least ₹1").max(1000000, "Target price is too high").nullable().optional(),
  /** Player counts (inside min..max) that users cannot pick. */
  disabledCounts: z.array(z.number().int()).max(100).default([]),
}).refine((v) => v.maxPlayers >= v.minPlayers, { message: "Maximum must be at least the minimum", path: ["maxPlayers"] })
  .refine((v) => !v.enabled || (v.targetPrice != null && v.targetPrice >= 1), { message: "Enter the target price to switch hosting on", path: ["targetPrice"] })
  .refine((v) => allowedPlayerCounts(v.minPlayers, v.maxPlayers, v.disabledCounts).length > 0, { message: "Keep at least one player count switched on", path: ["disabledCounts"] });

export async function saveSportConfig(p: z.infer<typeof sportConfigSchema>): Promise<void> {
  const ok = await one("select 1 as ok from venue_sports where venue_id = $1 and sport_id = $2", [p.venueId, p.sportId]);
  if (!ok) throw new ApiError("NOT_FOUND", "This venue does not offer that sport");
  await exec(
    `insert into hosting_sports (venue_id, sport_id, min_players, max_players, courts, active, target_price, disabled_counts) values ($1, $2, $3, $4, $5, $6, $7, $8::int[])
     on conflict (venue_id, sport_id) do update set min_players = excluded.min_players, max_players = excluded.max_players, courts = excluded.courts, active = excluded.active,
       target_price = excluded.target_price, disabled_counts = excluded.disabled_counts, updated_at = now()`,
    [p.venueId, p.sportId, p.minPlayers, p.maxPlayers, p.courts, p.enabled, p.targetPrice != null ? p.targetPrice.toFixed(2) : null,
     [...new Set(p.disabledCounts)].filter((n) => n >= p.minPlayers && n <= p.maxPlayers).sort((a, b) => a - b)]);
}

export const slotSchema = z.object({
  id: z.number().int().positive().optional(),
  venueId: z.number().int().positive(), sportId: z.number().int().positive(),
  startTime: z.string({ required_error: "Choose a start time" }).regex(TIME_RE, "Choose a valid start time"),
  durationMinutes: z.number({ required_error: "Choose a duration" }).int().min(30, "At least 30 minutes").max(360, "At most 6 hours"),
  active: z.boolean().default(true),
});

export async function saveSlot(p: z.infer<typeof slotSchema>): Promise<void> {
  const cfg = await one("select 1 as ok from hosting_sports where venue_id = $1 and sport_id = $2", [p.venueId, p.sportId]);
  if (!cfg) throw fail("startTime", "Save the players and courts for this sport first, then add slots");
  try {
    if (p.id) {
      const n = await exec("update hosting_slots set start_time = $2, duration_minutes = $3, active = $4, updated_at = now() where id = $1 and venue_id = $5 and sport_id = $6",
        [p.id, p.startTime, p.durationMinutes, p.active, p.venueId, p.sportId]);
      if (n === 0) throw new ApiError("NOT_FOUND", "Slot not found");
    } else {
      await exec("insert into hosting_slots (venue_id, sport_id, start_time, duration_minutes, active) values ($1, $2, $3, $4, $5)",
        [p.venueId, p.sportId, p.startTime, p.durationMinutes, p.active]);
    }
  } catch (e) {
    if (isUniqueViolation(e)) throw fail("startTime", "A slot starting at this time already exists");
    throw e;
  }
}

/** Existing games keep their own copy of the time, length and price, so deleting a slot never changes them. */
export async function deleteSlot(id: number): Promise<void> {
  const n = await exec("delete from hosting_slots where id = $1", [id]);
  if (n === 0) throw new ApiError("NOT_FOUND", "Slot not found");
}
