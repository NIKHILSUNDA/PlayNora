// Pure helpers shared by the Hosting UI and the server (no imports, safe in the browser).

export const HOSTING_LEVELS = ["All levels", "Beginner", "Intermediate", "Advanced"] as const;
/** Most seats one person can book in a single join. */
export const MAX_SEATS_PER_JOIN = 10;
/** Start times are stored as "HH:MM". */
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
/** A player's name: 2-60 characters. */
export const NAME_MIN = 2;
export const NAME_MAX = 60;

const pad = (n: number) => String(n).padStart(2, "0");
export const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const fromMinutes = (m: number) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
export const endTime = (start: string, minutes: number) => fromMinutes(toMinutes(start) + minutes);

/** "18:30" -> "6:30 PM" */
export function label12(t: string): string {
  const h = Number(t.slice(0, 2));
  return `${h % 12 === 0 ? 12 : h % 12}:${t.slice(3, 5)} ${h < 12 ? "AM" : "PM"}`;
}

/** 60 -> "1 hour", 90 -> "1 h 30 min", 45 -> "45 min" */
export function durationLabel(minutes: number): string {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} ${h === 1 ? "hour" : "hours"}`;
  return `${h} h ${m} min`;
}

export const hostingStatusLabel: Record<string, string> = {
  PENDING_APPROVAL: "Waiting for approval",
  AWAITING_PAYMENT: "Approved – payment pending",
  LIVE: "Live",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
};

/** A game lasts between 1 and 6 hours, in half-hour steps. */
export const MIN_GAME_MINUTES = 60;
export const MAX_GAME_MINUTES = 360;
/** Start and end times are picked on this grid (minutes). */
export const START_STEP_MINUTES = 30;

/** Price per person for ONE hour when the venue charges `venueTotal` an hour and `players` share it (rounded UP to a whole rupee). */
export const splitPrice = (venueTotal: number, players: number): number => Math.ceil(venueTotal / players);

/** Per-person price for a whole game: the one-hour price x the minutes played / 60, exact to the paise. */
export const gamePricePerPerson = (hourPrice: number, minutes: number): number => Math.round((Math.round(hourPrice * 100) * minutes) / 60) / 100;

/** "HH:MM" or "HH:MM:SS" closing / end time -> minutes; 00:00 and 23:59 both mean midnight (the end of the day). */
export const closeMinutes = (close: string): number => { const m = toMinutes(close); return m === 0 || m >= 23 * 60 + 59 ? 1440 : m; };

/** Length in minutes of a game from `start` to `end` (an end of 00:00 is midnight). */
export const gameMinutes = (start: string, end: string): number => closeMinutes(end) - toMinutes(start);

/** Start times (HH:MM) a game may begin at: inside the opening window, with room for at least the shortest game. */
export function startTimes(open: string, close: string): string[] {
  const out: string[] = [];
  const last = closeMinutes(close) - MIN_GAME_MINUTES;
  for (let m = Math.ceil(toMinutes(open) / START_STEP_MINUTES) * START_STEP_MINUTES; m <= last; m += START_STEP_MINUTES) out.push(fromMinutes(m));
  return out;
}

/** End times (HH:MM) offered after `start`: at least the shortest game later, at most the longest, never past closing. Midnight is "00:00". */
export function endTimes(close: string, start: string, maxMinutes: number = MAX_GAME_MINUTES): string[] {
  const out: string[] = [];
  const s = toMinutes(start), last = Math.min(closeMinutes(close), s + maxMinutes);
  for (let m = s + MIN_GAME_MINUTES; m <= last; m += START_STEP_MINUTES) out.push(fromMinutes(m));
  return out;
}

/** Whether [start, start + minutes) fits inside the opening window. */
export const fitsOpeningHours = (open: string, close: string, start: string, minutes: number): boolean =>
  toMinutes(start) >= toMinutes(open) && toMinutes(start) + minutes <= closeMinutes(close);
