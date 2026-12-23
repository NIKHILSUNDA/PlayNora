import type { GameSession, GameWithVenue } from "@/data/sessions";
import type {
  ApiResponse, AuthSession, Booking, PageData, PaymentOrder, SlotAvailability, Sport, Venue, VenueDetail,
} from "@/types";

// All backend access goes through this file. UI components never call fetch directly.
// The API now lives in this same Next.js app (src/app/api/v1), so the browser uses same-origin relative URLs and the
// refresh cookie needs no CORS. Server components read the database directly (see services/venues.server.ts); the
// absolute fallback below only exists for the rare server-side call to a public endpoint.
const base = () =>
  typeof window !== "undefined"
    ? ""
    : (process.env.NEXT_PUBLIC_SITE_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000")).replace(/\/+$/, "");

// The access token lives only in memory (never localStorage). The refresh token is an HttpOnly cookie.
let accessToken: string | null = null;
let onSessionLost: (() => void) | null = null;
export const setSessionLostHandler = (fn: (() => void) | null) => { onSessionLost = fn; };

type Query = Record<string, string | number | boolean | null | undefined>;
interface Opts extends Omit<RequestInit, "body"> { body?: unknown; form?: FormData; query?: Query; auth?: boolean }

function qs(q?: Query) {
  const p = new URLSearchParams();
  Object.entries(q ?? {}).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== "" && v !== "all") p.set(k, String(v)); });
  const s = p.toString();
  return s ? `?${s}` : "";
}

async function raw<T>(path: string, { body, form, query, auth = true, headers: h, ...init }: Opts = {}): Promise<ApiResponse<T>> {
  try {
    const headers = new Headers(h);
    if (body !== undefined && !form) headers.set("Content-Type", "application/json");
    if (auth && accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
    const res = await fetch(`${base()}/api/v1${path}${qs(query)}`, {
      ...init, headers, credentials: "include", cache: "no-store",
      body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
    const json = (await res.json().catch(() => null)) as Partial<ApiResponse<T>> | null;
    if (!res.ok || !json) {
      return { data: null, error: json?.error ?? `Request failed (${res.status})`, code: json?.code, fieldErrors: json?.fieldErrors, status: res.status };
    }
    return { data: (json.data ?? null) as T | null, error: null, status: res.status };
  } catch {
    return { data: null, error: "Cannot reach the server. Please check your connection and try again.", status: 0 };
  }
}

let refreshing: Promise<AuthSession | null> | null = null;
/** Exchanges the refresh cookie for a new session. Concurrent callers share one in-flight request. */
export function refreshSession(): Promise<AuthSession | null> {
  if (!refreshing) {
    refreshing = raw<AuthSession>("/auth/refresh", { method: "POST", auth: false })
      .then((r) => { accessToken = r.data?.accessToken ?? null; return r.data; })
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}

/** Authenticated request: on a 401 it refreshes the session once and retries. */
async function request<T>(path: string, opts: Opts = {}): Promise<ApiResponse<T>> {
  const first = await raw<T>(path, opts);
  if (first.status !== 401 || opts.auth === false) return first;
  const session = await refreshSession();
  if (!session) { onSessionLost?.(); return first; }
  return raw<T>(path, opts);
}

export const newIdempotencyKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/** Authenticated request with automatic session refresh; used by the admin services too. */
export const apiRequest = request;

const adopt = async (p: Promise<ApiResponse<AuthSession>>) => {
  const r = await p;
  if (r.data) accessToken = r.data.accessToken;
  return r;
};

export const authService = {
  signup: (b: { fullName: string; email: string; password: string; phone?: string }) =>
    adopt(raw<AuthSession>("/auth/register", { method: "POST", body: b, auth: false })),
  login: (b: { email: string; password: string }) =>
    adopt(raw<AuthSession>("/auth/login", { method: "POST", body: b, auth: false })),
  /** Exchanges a Google OAuth access token (from Google Identity Services) for a PlayNora session. */
  google: (accessToken: string) =>
    adopt(raw<AuthSession>("/auth/google", { method: "POST", body: { accessToken }, auth: false })),
  /** Always succeeds for well-formed emails (the server never reveals whether an account exists). */
  forgotPassword: (email: string) => raw<null>("/auth/forgot-password", { method: "POST", body: { email }, auth: false }),
  resetPassword: (token: string, newPassword: string) =>
    raw<null>("/auth/reset-password", { method: "POST", body: { token, newPassword }, auth: false }),
  refresh: refreshSession,
  logout: async () => { const r = await raw<null>("/auth/logout", { method: "POST" }); accessToken = null; return r; },
};

export const venueService = {
  list: (p: { sports?: Sport[]; q?: string; page?: number; size?: number } = {}) => {
    const qs = new URLSearchParams();
    p.sports?.forEach((s) => qs.append("sport", s));
    if (p.q?.trim()) qs.set("q", p.q.trim());
    qs.set("page", String(p.page ?? 0));
    qs.set("size", String(p.size ?? 20));
    return raw<PageData<Venue>>(`/venues?${qs}`, { auth: false });
  },
  get: (id: string) => raw<VenueDetail>(`/venues/${encodeURIComponent(id)}`, { auth: false }),
  sessions: (id: string) => raw<GameSession[]>(`/venues/${encodeURIComponent(id)}/sessions`, { auth: false }),
  slots: (id: string, date: string) =>
    raw<SlotAvailability[]>(`/venues/${encodeURIComponent(id)}/slots?date=${encodeURIComponent(date)}`, { auth: false }),
};

export const bookingService = {
  create: (b: { venueId: number; slotId: number; date: string; sport?: string }, idempotencyKey: string) =>
    request<Booking>("/bookings", { method: "POST", body: b, headers: { "Idempotency-Key": idempotencyKey } }),
  get: (id: string) => request<Booking>(`/bookings/${encodeURIComponent(id)}`),
  mine: (page = 0, size = 10) => request<PageData<Booking>>(`/bookings/me?page=${page}&size=${size}`),
};

export const platformService = {
  /** The platform fee a customer will be charged (0 when the admin has switched it off). */
  fee: () => raw<{ platformFee: number }>("/settings/public", { auth: false }),
};

export const sessionService = {
  /** Every live and upcoming game across all venues. */
  all: () => raw<GameWithVenue[]>("/sessions", { auth: false }),
  /** Reserves spots in a game (holds them 5 minutes), then the normal payment flow takes over. */
  join: (sessionId: number, b: { players: string[]; contactPhone: string }, idempotencyKey: string) =>
    request<Booking>(`/sessions/${sessionId}/join`, { method: "POST", body: b, headers: { "Idempotency-Key": idempotencyKey } }),
};

export const paymentService = {
  createOrder: (bookingId: string, coupon = "") => request<PaymentOrder>("/payments", { method: "POST", body: { bookingId, coupon } }),
  verify: (p: { razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string }) =>
    request<Booking>("/payments/verify", { method: "POST", body: p }),
};
