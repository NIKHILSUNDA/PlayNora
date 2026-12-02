import { z } from "zod";
import { one, exec } from "./db";

export interface PlatformDto { platformName: string; supportEmail: string; platformFee: number; platformFeeEnabled: boolean; cancellationWindowHours: number; maxAdvanceBookingDays: number; maintenanceMode: boolean }
export interface NotificationsDto { newBooking: boolean; cancellation: boolean; paymentFailure: boolean; venueSubmission: boolean; dailySummary: boolean }
export interface SettingsDto { platform: PlatformDto; notifications: NotificationsDto }

interface Row {
  platform_name: string; support_email: string; platform_fee: number; platform_fee_enabled: boolean; cancellation_window_hours: number; max_advance_booking_days: number;
  maintenance_mode: boolean; notify_new_booking: boolean; notify_cancellation: boolean; notify_payment_failure: boolean;
  notify_venue_submission: boolean; notify_daily_summary: boolean;
}

const toDto = (s: Row): SettingsDto => ({
  platform: { platformName: s.platform_name, supportEmail: s.support_email, platformFee: s.platform_fee, platformFeeEnabled: s.platform_fee_enabled, cancellationWindowHours: s.cancellation_window_hours, maxAdvanceBookingDays: s.max_advance_booking_days, maintenanceMode: s.maintenance_mode },
  notifications: { newBooking: s.notify_new_booking, cancellation: s.notify_cancellation, paymentFailure: s.notify_payment_failure, venueSubmission: s.notify_venue_submission, dailySummary: s.notify_daily_summary },
});

async function load(): Promise<Row> {
  const r = await one<Row>("select * from platform_settings where id = 1");
  if (!r) throw new Error("platform_settings row missing; run the database migrations");
  return r;
}

// Booking reads these on every request, so a short per-instance cache avoids a DB hit each time.
let cached: { v: PlatformDto; at: number } | null = null;
const CACHE_MS = 10_000;
export async function platform(): Promise<PlatformDto> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.v;
  const v = toDto(await load()).platform;
  cached = { v, at: Date.now() };
  return v;
}

/** The fee actually charged on a booking: the configured amount when the admin has the fee switched on, otherwise nothing. */
export const chargedPlatformFee = (p: PlatformDto): number => (p.platformFeeEnabled ? p.platformFee : 0);

export async function getSettings(): Promise<SettingsDto> { return toDto(await load()); }

export const settingsPatch = z.object({
  platform: z.object({
    platformName: z.string().min(1).max(60).optional(),
    supportEmail: z.string().email().max(254).optional(),
    platformFee: z.number().min(0).max(5000).optional(),
    platformFeeEnabled: z.boolean().optional(),
    cancellationWindowHours: z.number().int().min(0).max(720).optional(),
    maxAdvanceBookingDays: z.number().int().min(1).max(365).optional(),
    maintenanceMode: z.boolean().optional(),
  }).partial().optional(),
  notifications: z.object({
    newBooking: z.boolean().optional(), cancellation: z.boolean().optional(), paymentFailure: z.boolean().optional(),
    venueSubmission: z.boolean().optional(), dailySummary: z.boolean().optional(),
  }).partial().optional(),
});

/** PATCH: every field optional; only provided fields change. */
export async function updateSettings(patch: z.infer<typeof settingsPatch>): Promise<SettingsDto> {
  const sets: string[] = [];
  const vals: unknown[] = [];
  const add = (col: string, v: unknown) => { if (v !== undefined) { vals.push(v); sets.push(`${col} = $${vals.length}`); } };
  const p = patch.platform;
  if (p) {
    add("platform_name", p.platformName?.trim()); add("support_email", p.supportEmail?.trim());
    add("platform_fee", p.platformFee === undefined ? undefined : p.platformFee.toFixed(2));
    add("platform_fee_enabled", p.platformFeeEnabled);
    add("cancellation_window_hours", p.cancellationWindowHours); add("max_advance_booking_days", p.maxAdvanceBookingDays);
    add("maintenance_mode", p.maintenanceMode);
  }
  const n = patch.notifications;
  if (n) {
    add("notify_new_booking", n.newBooking); add("notify_cancellation", n.cancellation); add("notify_payment_failure", n.paymentFailure);
    add("notify_venue_submission", n.venueSubmission); add("notify_daily_summary", n.dailySummary);
  }
  if (sets.length) await exec(`update platform_settings set ${sets.join(", ")}, updated_at = now() where id = 1`, vals);
  cached = null;
  return getSettings();
}
