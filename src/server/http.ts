export type ErrorCode =
  | "VALIDATION_FAILED" | "BAD_REQUEST" | "UNAUTHORIZED" | "INVALID_CREDENTIALS" | "TOKEN_INVALID" | "FORBIDDEN"
  | "ACCOUNT_DISABLED" | "NOT_FOUND" | "EMAIL_TAKEN" | "SLOT_UNAVAILABLE" | "BOOKING_NOT_PAYABLE" | "BOOKING_EXPIRED"
  | "IDEMPOTENCY_CONFLICT" | "CONFLICT" | "PAYMENT_VERIFICATION_FAILED" | "RATE_LIMITED" | "MAINTENANCE"
  | "PAYLOAD_TOO_LARGE" | "PAYMENT_GATEWAY_ERROR" | "PAYMENT_GATEWAY_NOT_CONFIGURED" | "INTERNAL_ERROR";

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400, BAD_REQUEST: 400, UNAUTHORIZED: 401, INVALID_CREDENTIALS: 401, TOKEN_INVALID: 401,
  FORBIDDEN: 403, ACCOUNT_DISABLED: 403, NOT_FOUND: 404, EMAIL_TAKEN: 409, SLOT_UNAVAILABLE: 409,
  BOOKING_NOT_PAYABLE: 409, BOOKING_EXPIRED: 409, IDEMPOTENCY_CONFLICT: 409, CONFLICT: 409,
  PAYMENT_VERIFICATION_FAILED: 400, RATE_LIMITED: 429, MAINTENANCE: 503, PAYLOAD_TOO_LARGE: 413,
  PAYMENT_GATEWAY_ERROR: 502, PAYMENT_GATEWAY_NOT_CONFIGURED: 503, INTERNAL_ERROR: 500,
};

/** Expected business/validation failure (normal control flow, not logged as an error). */
export class ApiError extends Error {
  constructor(public code: ErrorCode, message: string, public fieldErrors?: Record<string, string>, public headers?: Record<string, string>) {
    super(message);
  }
  get status() { return STATUS[this.code]; }
}

const NO_STORE = { "Cache-Control": "no-store" };

/** Uniform envelope: data and error are always present (matches the frontend contract). */
export function ok<T>(data: T, status = 200, headers: HeadersInit = {}): Response {
  return Response.json({ data, error: null }, { status, headers: { ...NO_STORE, ...(headers as Record<string, string>) } });
}

export function errorResponse(e: unknown): Response {
  if (e instanceof ApiError) {
    const body: Record<string, unknown> = { data: null, error: e.message };
    body.code = e.code;
    if (e.fieldErrors) body.fieldErrors = e.fieldErrors;
    return Response.json(body, { status: e.status, headers: { ...NO_STORE, ...(e.headers ?? {}) } });
  }
  const pg = e as { code?: string; message?: string };
  if (pg?.code === "23505") {
    console.warn("Unmapped unique violation:", pg.message);
    return errorResponse(new ApiError("CONFLICT", "The request conflicts with existing data"));
  }
  console.error("Unhandled error:", e);
  return errorResponse(new ApiError("INTERNAL_ERROR", "Something went wrong. Please try again."));
}

type Handler<C> = (req: Request, ctx: C) => Promise<Response>;
/** Wraps a route handler so every thrown error becomes the standard JSON envelope. */
export function route<C = unknown>(fn: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    try { return await fn(req, ctx); } catch (e) { return errorResponse(e); }
  };
}

export async function readJson(req: Request): Promise<unknown> {
  try { return await req.json(); } catch { throw new ApiError("BAD_REQUEST", "Malformed or invalid request"); }
}

export const qparams = (req: Request) => new URL(req.url).searchParams;

export function bearer(req: Request): string | null {
  const h = req.headers.get("authorization");
  return h && h.startsWith("Bearer ") ? h.slice(7).trim() : null;
}

export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-vercel-forwarded-for") ?? req.headers.get("x-forwarded-for") ?? "";
  return (fwd.split(",")[0] || req.headers.get("x-real-ip") || "unknown").trim().slice(0, 64);
}

export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

/** Parses a numeric route/query id; anything non-numeric is a 400 like Spring's type mismatch. */
export function intParam(v: string | null | undefined, name = "id"): number {
  if (v == null || !/^\d{1,15}$/.test(v)) throw new ApiError("BAD_REQUEST", `Malformed or invalid ${name}`);
  return Number(v);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function uuidParam(v: string | null | undefined, name = "id"): string {
  if (!v || !UUID_RE.test(v)) throw new ApiError("BAD_REQUEST", `Malformed or invalid ${name}`);
  return v.toLowerCase();
}
