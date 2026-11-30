import { ENDPOINTS } from "@/config/api";
import type { AdminBooking, AdminReport, AdminSettings, AdminStats, AdminVenue, ListQuery, Page, ReportQuery, SessionUser, SportInput, SportRecord, Transaction, TransactionSummary, UserAccount, VenueInput, AdminGame, GameInput, AccountStatus, SportStatus, VenueStatus } from "@/types/admin";
import { http } from "./http";

/**
 * Admin API service layer. UI code calls ONLY these functions.
 * Every function resolves to `{ data, error }` and never throws.
 */
const id = encodeURIComponent;
const U = ENDPOINTS;


export const statsApi = {
  get: () => http<AdminStats>(U.stats),
};

export const reportsApi = {
  get: (q: ReportQuery) => http<AdminReport>(U.reports, { query: { ...q } }),
};

export const usersApi = {
  list: (q: ListQuery) => http<Page<UserAccount>>(U.users, { query: q }),
  get: (uid: string) => http<UserAccount>(`${U.users}/${id(uid)}`),
  setStatus: (uid: string, status: AccountStatus) => http<UserAccount>(`${U.users}/${id(uid)}/status`, { method: "PATCH", body: { status } }),
  bookings: (uid: string) => http<AdminBooking[]>(`${U.users}/${id(uid)}/bookings`),
  /** Permanent delete; the server refuses users with active bookings or payment history. */
  remove: (uid: string) => http<null>(`${U.users}/${id(uid)}`, { method: "DELETE" }),
};

export const venuesApi = {
  list: (q: ListQuery) => http<Page<AdminVenue>>(U.venues, { query: q }),
  create: (v: VenueInput) => http<AdminVenue>(U.venues, { method: "POST", body: v }),
  update: (vid: string, v: VenueInput) => http<AdminVenue>(`${U.venues}/${id(vid)}`, { method: "PUT", body: v }),
  /** Approve = ACTIVE, reject = REJECTED (+reason), (de)activate = ACTIVE/INACTIVE. */
  setStatus: (vid: string, status: VenueStatus, reason?: string) => http<AdminVenue>(`${U.venues}/${id(vid)}/status`, { method: "PATCH", body: { status, reason } }),
  remove: (vid: string) => http<null>(`${U.venues}/${id(vid)}`, { method: "DELETE" }),
  uploadImage: (file: File) => {
    const form = new FormData(); form.append("file", file);
    return http<{ url: string }>(U.venueImages, { method: "POST", form });
  },
};

export const gamesApi = {
  /** Games of one venue (active ones from the last week onwards). */
  list: (venueId: string) => http<AdminGame[]>(U.sessions, { query: { venueId } }),
  create: (venueId: string, g: GameInput) => http<AdminGame>(U.sessions, { method: "POST", body: { ...g, venueId: Number(venueId) } }),
  update: (gid: number, g: GameInput) => http<AdminGame>(`${U.sessions}/${gid}`, { method: "PUT", body: g }),
  cancel: (gid: number) => http<null>(`${U.sessions}/${gid}/cancel`, { method: "POST" }),
};

export const bookingsApi = {
  list: (q: ListQuery) => http<Page<AdminBooking>>(U.bookings, { query: q }),
  get: (bid: string) => http<AdminBooking>(`${U.bookings}/${id(bid)}`),
  cancel: (bid: string, reason: string) => http<AdminBooking>(`${U.bookings}/${id(bid)}/cancel`, { method: "POST", body: { reason } }),
  remove: (bid: string) => http<null>(`${U.bookings}/${id(bid)}`, { method: "DELETE" }),
};

export const transactionsApi = {
  list: (q: ListQuery) => http<Page<Transaction>>(U.transactions, { query: q }),
  get: (tid: string) => http<Transaction>(`${U.transactions}/${id(tid)}`),
  summary: () => http<TransactionSummary>(U.transactionSummary),
  refund: (tid: string) => http<Transaction>(`${U.transactions}/${id(tid)}/refund`, { method: "POST" }),
  /** Manual reconcile (records an admin's verification; never calls Razorpay). */
  setStatus: (tid: string, b: { status: "REFUND_REQUIRED" | "REFUNDED"; reason: string; reference?: string; moneyVerified?: boolean }) =>
    http<Transaction>(`${U.transactions}/${id(tid)}/status`, { method: "PATCH", body: b }),
};

export const sportsApi = {
  /** Admin needs inactive sports too; the backend must only honour includeInactive for ADMIN. */
  list: () => http<SportRecord[]>(U.sports, { query: { includeInactive: true } }),
  create: (s: SportInput) => http<SportRecord>(U.sports, { method: "POST", body: s }),
  update: (sid: string, s: SportInput) => http<SportRecord>(`${U.sports}/${id(sid)}`, { method: "PUT", body: s }),
  setStatus: (sid: string, status: SportStatus) => http<SportRecord>(`${U.sports}/${id(sid)}/status`, { method: "PATCH", body: { status } }),
};

export const settingsApi = {
  get: () => http<AdminSettings>(U.settings),
  update: (patch: Partial<AdminSettings>) => http<AdminSettings>(U.settings, { method: "PATCH", body: patch }),
  profile: () => http<SessionUser>(U.profile),
  updateProfile: (p: { name: string; email: string; phone: string }) => http<SessionUser>(U.profile, { method: "PUT", body: p }),
  /** Password is sent over TLS to the backend and never stored client-side. */
  changePassword: (currentPassword: string, newPassword: string) => http<null>(U.changePassword, { method: "POST", body: { currentPassword, newPassword } }),
};
