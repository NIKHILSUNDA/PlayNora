// Time and money rules for hosted games. Pure functions (no database), so they are unit-tested.
import { NAME_MAX, NAME_MIN } from "../lib/hosting";
import { addDays, isValidDate, istInstant, toPaise, todayIST } from "./time";

export interface HostingLimits { minAdvanceHours: number; maxAdvanceDays: number }
export interface RuleError { field: string; message: string }

export const gameStart = (date: string, start: string): Date => istInstant(date, start);
export const gameEnd = (date: string, start: string, minutes: number): Date => new Date(gameStart(date, start).getTime() + minutes * 60_000);

/** Fixed price per person x number of people, exact to the paise. */
export const hostingAmount = (pricePerPerson: number, people: number): number => (toPaise(pricePerPerson) * people) / 100;

/**
 * Whether a game may be requested for the chosen start time: a valid date, at least `minAdvanceHours` from `now`
 * (the "4 hours before" rule) and not further than `maxAdvanceDays` ahead. The start time is chosen by the host inside the venue's opening hours.
 */
export function checkHostWindow(r: { date: string; startTime: string }, limits: HostingLimits, now: Date = new Date()): RuleError | null {
  if (!isValidDate(r.date)) return { field: "date", message: "Choose a valid date" };
  if (gameStart(r.date, r.startTime).getTime() < now.getTime() + limits.minAdvanceHours * 3_600_000) {
    return { field: "startTime", message: `A game must be created at least ${limits.minAdvanceHours} hours before it starts` };
  }
  if (r.date > addDays(todayIST(now), limits.maxAdvanceDays)) return { field: "date", message: `You can host up to ${limits.maxAdvanceDays} days ahead` };
  return null;
}

/** Player capacity chosen by the host must sit inside the admin's range for that venue + sport. */
export function checkCapacity(totalSpots: number, min: number, max: number): RuleError | null {
  if (!Number.isInteger(totalSpots) || totalSpots < min || totalSpots > max) return { field: "totalSpots", message: `Choose between ${min} and ${max} players for this game` };
  return null;
}

/** Cleans a list of player names; returns an error when a required name is missing, any is too short/long, or the count does not match. */
export function checkNames(names: string[], expected: number, required: number = expected): { names: string[]; error: string | null } {
  const clean = names.map((n) => n.replace(/\s+/g, " ").trim());
  if (clean.length !== expected) return { names: clean, error: `Enter a name for each of the ${expected} players` };
  // Only the first `required` names must be filled in. An empty optional name becomes "Guest N" so every seat still has a label.
  for (let i = required; i < clean.length; i++) if (clean[i] === "") clean[i] = `Guest ${i + 1}`;
  const bad = clean.findIndex((n) => n.length < NAME_MIN || n.length > NAME_MAX);
  if (bad >= 0) return { names: clean, error: `Player ${bad + 1}: enter a name of ${NAME_MIN}-${NAME_MAX} characters` };
  return { names: clean, error: null };
}

/** Seats still free: capacity minus the host's party, confirmed joins and unexpired holds. Never negative. */
export const seatsLeft = (total: number, hostSeats: number, confirmed: number, held: number): number => Math.max(0, total - hostSeats - confirmed - held);

/** Latest moment the host can pay: the admin's payment window, but never later than 30 minutes before the game. */
export const payDeadline = (approvedAt: Date, windowHours: number, start: Date): Date =>
  new Date(Math.min(approvedAt.getTime() + windowHours * 3_600_000, start.getTime() - 30 * 60_000));

/** A deadline too close to approval is useless to the host: the request is expired instead of approved. */
export const MIN_PAYABLE_MINUTES = 15;
export const isPayable = (approvedAt: Date, deadline: Date) => deadline.getTime() >= approvedAt.getTime() + MIN_PAYABLE_MINUTES * 60_000;

/** A joiner's seats are held this long while they pay. */
export const JOIN_HOLD_MINUTES = 10;
