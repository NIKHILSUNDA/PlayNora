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

/** A game can run for at most this long (matches the database limit on hosted_games.duration_minutes). */
export const MAX_BLOCK_MINUTES = 360;

export interface BlockSlot { id: number; start: string; durationMinutes: number; pricePerPerson: number }
export interface SlotBlock { ids: number[]; start: string; end: string; durationMinutes: number; pricePerPerson: number }

/**
 * Several chosen slots become ONE game: they must run back-to-back (each starts exactly when the previous one ends).
 * The game starts with the first slot, lasts as long as all of them together, and costs the sum of their per-person prices.
 * Used by the form (to validate as you pick) and by the server (never trusts the browser).
 */
export function buildBlock(slots: BlockSlot[]): { block: SlotBlock | null; error: string | null } {
  if (slots.length === 0) return { block: null, error: "Choose at least one time slot" };
  if (new Set(slots.map((s) => s.id)).size !== slots.length) return { block: null, error: "A time slot was chosen twice" };
  const sorted = [...slots].sort((a, b) => toMinutes(a.start) - toMinutes(b.start));
  for (let i = 1; i < sorted.length; i++) {
    if (toMinutes(sorted[i].start) !== toMinutes(sorted[i - 1].start) + sorted[i - 1].durationMinutes) {
      return { block: null, error: "Choose back-to-back time slots for one game. For a separate time, create another game." };
    }
  }
  const durationMinutes = sorted.reduce((n, s) => n + s.durationMinutes, 0);
  if (durationMinutes > MAX_BLOCK_MINUTES) return { block: null, error: `A game can be at most ${MAX_BLOCK_MINUTES / 60} hours long` };
  const paise = sorted.reduce((n, s) => n + Math.round(s.pricePerPerson * 100), 0);
  return { block: { ids: sorted.map((s) => s.id), start: sorted[0].start, end: endTime(sorted[0].start, durationMinutes), durationMinutes, pricePerPerson: paise / 100 }, error: null };
}
