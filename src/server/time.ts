import { TIMEZONE } from "./env";

const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const hms = new Intl.DateTimeFormat("en-GB", { timeZone: TIMEZONE, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });

/** Today's date in India as YYYY-MM-DD. */
export const todayIST = (now = new Date()) => ymd.format(now);
/** Current India wall-clock time as HH:MM:SS. */
export const nowTimeIST = (now = new Date()) => hms.format(now);

/** IST has no daylight saving, so a fixed +05:30 offset is exact. */
export const istInstant = (date: string, time: string) => new Date(`${date}T${time.length === 5 ? time + ":00" : time}+05:30`);

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** "18:00:00" -> "18:00" (what the old API's LocalTime.toString() produced). */
export const hm = (t: string) => t.slice(0, 5);

/** 18:00 -> "6:00 PM" (locale independent, matches the labels the frontend already uses). */
export function label(t: string): string {
  const h = Number(t.slice(0, 2));
  const m = t.slice(3, 5);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${h < 12 ? "AM" : "PM"}`;
}

/** start + minutes as HH:MM (wraps at midnight like LocalTime.plusMinutes). */
export function plusMinutes(t: string, minutes: number): string {
  const total = (Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) + minutes) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export function isValidDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Money helpers: all arithmetic is done in integer paise, then rendered as an exact 2-decimal string. */
export const toPaise = (amount: number) => Math.round(amount * 100);
export const money = (paise: number) => (paise / 100).toFixed(2);
