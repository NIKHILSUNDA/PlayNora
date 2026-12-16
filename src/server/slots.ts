import { z } from "zod";
import { exec, one, rows, tx } from "./db";
import { ApiError } from "./http";
import { SESSION_SPOTS_TAKEN, SESSION_TAKEN_WHERE } from "./bookings";
import { istInstant, todayIST } from "./time";
import type { SlotBoard, SlotGame } from "@/types/slots";

const START = "((g.game_date + g.start_time) at time zone 'Asia/Kolkata')";
const END = `(${START} + make_interval(mins => g.duration_minutes))`;
const joins = (where: string) => `(select coalesce(sum(j.seats), 0) from hosted_game_joins j where j.game_id = g.id and ${where})`;
const CONFIRMED = joins("j.status = 'CONFIRMED'");
const HELD = joins("j.status = 'PENDING_PAYMENT' and j.hold_expires_at > now()");

type Row = Omit<SlotGame, "left">;
const withLeft = (g: Row): SlotGame => ({ ...g, online: Number(g.online), left: Math.max(0, g.total - Number(g.online) - g.host - g.offline) });

/** Every live and upcoming game, venue games and hosted games apart. */
export async function slotBoard(): Promise<SlotBoard> {
  const venue = await rows<Row & { end: string }>(
    `select g.id, g.title, g.sport_name as sport, v.name as venue, g.phase, g.session_date as date,
            to_char(g.start_time, 'HH24:MI') as start, to_char(g.end_time, 'HH24:MI') as "end",
            g.total_spots as total, g.offline_seats as offline, 0 as host,
            (select ${SESSION_SPOTS_TAKEN} from bookings where session_id = g.id and ${SESSION_TAKEN_WHERE}) as online
       from game_sessions g join venues v on v.id = g.venue_id
      where g.status = 'ACTIVE' and v.status = 'ACTIVE' and g.session_date >= $1
      order by g.session_date, g.start_time, g.id`, [todayIST()]);
  const hosting = await rows<Row>(
    `select g.id, g.title, s.name as sport, v.name as venue,
            case when ${START} <= now() then 'LIVE' else 'UPCOMING' end as phase, g.game_date as date,
            to_char(g.start_time, 'HH24:MI') as start, to_char(g.start_time + make_interval(mins => g.duration_minutes), 'HH24:MI') as "end",
            g.total_spots as total, g.offline_seats as offline, g.host_seats as host, ${CONFIRMED} + ${HELD} as online
       from hosted_games g join venues v on v.id = g.venue_id join sports s on s.id = g.sport_id
      where g.status = 'LIVE' and v.status = 'ACTIVE' and ${END} > now()
      order by g.game_date, g.start_time, g.id`);
  const now = Date.now();
  return { venue: venue.filter((g) => istInstant(g.date, g.end).getTime() > now).map(withLeft), hosting: hosting.map(withLeft) };
}

export const offlineSchema = z.object({
  kind: z.enum(["venue", "hosting"]),
  id: z.number().int().positive(),
  offline: z.number().int("Enter a whole number").min(0, "Cannot be negative").max(200),
});

/** Sets the number of offline players of one game. The row lock is the same one online joins take, so no overselling. */
export async function setOfflineSeats({ kind, id, offline }: z.infer<typeof offlineSchema>, actor: string): Promise<void> {
  await tx(async (c) => {
    const table = kind === "venue" ? "game_sessions" : "hosted_games";
    const g = await one<{ total_spots: number; host_seats?: number; status: string }>(`select * from ${table} where id = $1 for update`, [id], c);
    if (!g || g.status !== (kind === "venue" ? "ACTIVE" : "LIVE")) throw new ApiError("NOT_FOUND", "Game not found");
    const sql = kind === "venue"
      ? `select ${SESSION_SPOTS_TAKEN} as n from bookings where session_id = $1 and ${SESSION_TAKEN_WHERE}`
      : `select ${CONFIRMED} + ${HELD} as n from hosted_games g where g.id = $1`;
    const online = Number((await one<{ n: number }>(sql, [id], c))!.n);
    const max = Math.max(0, g.total_spots - online - (g.host_seats ?? 0));
    if (offline > max) throw new ApiError("VALIDATION_FAILED", `Only ${max} offline ${max === 1 ? "spot" : "spots"} possible, the rest are booked online`);
    await exec(`update ${table} set offline_seats = $2 where id = $1`, [id, offline], c);
    await exec("insert into audit_log (actor_id, action, entity_type, entity_id, details) values ($1,'OFFLINE_SEATS_SET','GAME',$2,$3)",
      [actor, String(id), `${kind} game: ${offline} offline players`], c);
  });
}
