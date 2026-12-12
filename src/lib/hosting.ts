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

/** A game lasts 1..MAX_GAME_HOURS whole hours. */
export const MAX_GAME_HOURS = 6;
/** The host picks a start time on this grid (minutes). */
export const START_STEP_MINUTES = 30;

/** Price per person for ONE hour when the venue charges `venueTotal` an hour and `players` share it (rounded UP to a whole rupee). */
export const splitPrice = (venueTotal: number, players: number): number => Math.ceil(venueTotal / players);

/** Per-person price for a whole game: the one-hour price x hours, exact to the paise. */
export const gamePricePerPerson = (hourPrice: number, hours: number): number => Math.round(hourPrice * 100) * hours / 100;

/** "HH:MM" or "HH:MM:SS" closing time -> minutes; 23:59 and 00:00 both mean the venue is open until midnight. */
export const closeMinutes = (close: string): number => { const m = toMinutes(close); return m === 0 || m >= 23 * 60 + 59 ? 1440 : m; };

/** Start times (HH:MM) a game of `hours` hours may begin at, inside the venue's opening hours. */
export function startTimes(open: string, close: string, hours: number): string[] {
  const out: string[] = [];
  const last = closeMinutes(close) - hours * 60;
  for (let m = Math.ceil(toMinutes(open) / START_STEP_MINUTES) * START_STEP_MINUTES; m <= last; m += START_STEP_MINUTES) out.push(fromMinutes(m));
  return out;
}

/** Whether [start, start + hours) fits inside the opening hours. */
export const fitsOpeningHours = (open: string, close: string, start: string, hours: number): boolean =>
  toMinutes(start) >= toMinutes(open) && toMinutes(start) + hours * 60 <= closeMinutes(close);
