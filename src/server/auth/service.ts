import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { Db, exec, isUniqueViolation, one, pool, tx } from "../db";
import { ApiError, bearer } from "../http";
import { BCRYPT_ROUNDS, REFRESH_COOKIE, REFRESH_COOKIE_PATH, REFRESH_TOKEN_TTL_SECONDS, ACCESS_TOKEN_TTL_SECONDS, siteUrl } from "../env";
import { sendMail } from "../mail";
import { opaqueToken, sha256Hex } from "./crypto";
import { verifyGoogleAccessToken } from "./google";
import { issueAccessToken, parseAccessToken, Role } from "./jwt";

/** A refresh token revoked this recently is treated as a benign race (two tabs), not as theft. */
const REUSE_GRACE_SECONDS = 10;
const RESET_TTL_SECONDS = 30 * 60;

export interface UserRow {
  id: string; email: string; password_hash: string; full_name: string; phone: string | null;
  role: Role; status: "ACTIVE" | "BLOCKED"; google_sub: string | null;
}
export interface UserDto { id: string; email: string; fullName: string; phone: string | null; role: Role }
export interface AuthResponse { accessToken: string; tokenType: string; expiresInSeconds: number; user: UserDto }
export interface Session { body: AuthResponse; refreshToken: string }

export const userDto = (u: Pick<UserRow, "id" | "email" | "full_name" | "phone" | "role">): UserDto =>
  ({ id: u.id, email: u.email, fullName: u.full_name, phone: u.phone, role: u.role });
export const normalizeEmail = (e: string) => e.trim().toLowerCase();

// ---- refresh-token cookie (HttpOnly, scoped to /api/v1/auth, so page JavaScript can never read it) ----
export function refreshCookie(value: string, maxAgeSeconds: number): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${REFRESH_COOKIE}=${encodeURIComponent(value)}; Path=${REFRESH_COOKIE_PATH}; Max-Age=${maxAgeSeconds}; HttpOnly; SameSite=Lax${secure}`;
}
export const setRefreshCookie = (token: string) => refreshCookie(token, REFRESH_TOKEN_TTL_SECONDS);
export const clearRefreshCookie = () => refreshCookie("", 0);

let dummyHash: string | null = null;

async function issueSession(user: Pick<UserRow, "id" | "email" | "full_name" | "phone" | "role">, db: Db = pool()): Promise<Session> {
  const access = await issueAccessToken(user.id, user.role);
  const raw = opaqueToken();
  await exec(
    "insert into refresh_tokens (id, user_id, token_hash, expires_at) values ($1, $2, $3, now() + make_interval(secs => $4))",
    [randomUUID(), user.id, sha256Hex(raw), REFRESH_TOKEN_TTL_SECONDS], db);
  return { body: { accessToken: access.token, tokenType: "Bearer", expiresInSeconds: ACCESS_TOKEN_TTL_SECONDS, user: userDto(user) }, refreshToken: raw };
}

const SESSION_EXPIRED = () => new ApiError("TOKEN_INVALID", "Session expired. Please log in again.");

export async function register(r: { email: string; password: string; fullName: string; phone?: string | null }): Promise<Session> {
  const email = normalizeEmail(r.email);
  if (await one("select 1 from users where email = $1", [email])) throw new ApiError("EMAIL_TAKEN", "An account with this email already exists");
  const hash = await bcrypt.hash(r.password, BCRYPT_ROUNDS);
  const id = randomUUID();
  const phone = r.phone && r.phone.trim() ? r.phone.trim() : null;
  try {
    await exec("insert into users (id, email, password_hash, full_name, phone) values ($1, $2, $3, $4, $5)", [id, email, hash, r.fullName.trim(), phone]);
  } catch (e) {
    if (isUniqueViolation(e)) throw new ApiError("EMAIL_TAKEN", "An account with this email already exists");
    throw e;
  }
  return issueSession({ id, email, full_name: r.fullName.trim(), phone, role: "USER" });
}

export async function login(r: { email: string; password: string }): Promise<Session> {
  const user = await one<UserRow>("select * from users where email = $1", [normalizeEmail(r.email)]);
  // Compare against a dummy hash when the email is unknown so timing does not reveal which emails exist.
  if (!user) dummyHash ??= await bcrypt.hash("playnora-timing-equaliser", BCRYPT_ROUNDS);
  const matches = await bcrypt.compare(r.password, user?.password_hash ?? dummyHash!);
  if (!user || !matches) throw new ApiError("INVALID_CREDENTIALS", "Invalid email or password");
  if (user.status !== "ACTIVE") throw new ApiError("ACCOUNT_DISABLED", "This account has been blocked. Contact support.");
  return issueSession(user);
}

/** Rotates the refresh token; reuse of an old token revokes the whole family (and that revocation is committed). */
export async function refresh(rawToken: string | null): Promise<Session> {
  if (!rawToken || !rawToken.trim()) throw SESSION_EXPIRED();
  const outcome = await tx<{ session?: Session; fail?: true }>(async (c) => {
    const stored = await one<{ id: string; user_id: string; expires_at: Date; revoked_at: Date | null }>(
      "select id, user_id, expires_at, revoked_at from refresh_tokens where token_hash = $1 for update", [sha256Hex(rawToken)], c);
    if (!stored) return { fail: true };
    const now = Date.now();
    if (stored.revoked_at) {
      if (stored.revoked_at.getTime() < now - REUSE_GRACE_SECONDS * 1000) {
        const n = await exec("update refresh_tokens set revoked_at = now() where user_id = $1 and revoked_at is null", [stored.user_id], c);
        console.warn(`Refresh token reuse detected for user ${stored.user_id}; revoked ${n} active tokens`);
      }
      return { fail: true };
    }
    if (stored.expires_at.getTime() < now) return { fail: true };
    const user = await one<UserRow>("select * from users where id = $1 and status = 'ACTIVE'", [stored.user_id], c);
    if (!user) return { fail: true };
    await exec("update refresh_tokens set revoked_at = now() where id = $1", [stored.id], c);
    return { session: await issueSession(user, c) };
  });
  if (!outcome.session) throw SESSION_EXPIRED();
  return outcome.session;
}

/** Verifies the current password, sets the new one and signs out every other session (a fresh one is returned). */
export async function changePassword(userId: string, current: string, next: string): Promise<Session> {
  const user = await one<UserRow>("select * from users where id = $1", [userId]);
  if (!user) throw new ApiError("UNAUTHORIZED", "Account not found");
  if (!(await bcrypt.compare(current, user.password_hash))) throw new ApiError("INVALID_CREDENTIALS", "Current password is incorrect");
  if (await bcrypt.compare(next, user.password_hash)) throw new ApiError("VALIDATION_FAILED", "Choose a password you have not used before");
  const hash = await bcrypt.hash(next, BCRYPT_ROUNDS);
  return tx(async (c) => {
    await exec("update users set password_hash = $2, updated_at = now() where id = $1", [userId, hash], c);
    await exec("update refresh_tokens set revoked_at = now() where user_id = $1 and revoked_at is null", [userId], c);
    return issueSession(user, c);
  });
}

export async function logout(rawRefresh: string | null, req: Request): Promise<void> {
  if (rawRefresh && rawRefresh.trim()) {
    await exec("update refresh_tokens set revoked_at = now() where token_hash = $1 and revoked_at is null", [sha256Hex(rawRefresh)]);
  }
  const access = bearer(req);
  if (access) {
    try {
      const p = await parseAccessToken(access);
      await exec("insert into token_denylist (jti, expires_at) values ($1, $2) on conflict do nothing", [p.jti, p.expiresAt]);
    } catch { /* already invalid/expired: nothing to revoke */ }
  }
}

/** Housekeeping, called from the daily cron route. */
export async function purgeExpired(): Promise<{ refreshTokens: number; resetTokens: number; denylist: number; rateLimits: number }> {
  const refreshTokens = await exec("delete from refresh_tokens where expires_at < now() - interval '1 day'");
  const resetTokens = await exec("delete from password_reset_tokens where expires_at < now() - interval '1 day'");
  const denylist = await exec("delete from token_denylist where expires_at < now()");
  const rateLimits = await exec("delete from rate_limits where window_start < $1", [Math.floor(Date.now() / 60000) - 10]);
  return { refreshTokens, resetTokens, denylist, rateLimits };
}

// ---------------- account recovery & Google sign-in ----------------

/** Always returns normally: the response must not reveal whether the e-mail has an account. */
export async function forgotPassword(rawEmail: string): Promise<void> {
  const user = await one<UserRow>("select * from users where email = $1 and status = 'ACTIVE'", [normalizeEmail(rawEmail)]);
  if (!user) return;
  const raw = opaqueToken();
  await tx(async (c) => {
    await exec("update password_reset_tokens set used_at = now() where user_id = $1 and used_at is null", [user.id], c);
    await exec("insert into password_reset_tokens (id, user_id, token_hash, expires_at) values ($1, $2, $3, now() + make_interval(secs => $4))",
      [randomUUID(), user.id, sha256Hex(raw), RESET_TTL_SECONDS], c);
  });
  const link = `${siteUrl()}/login?mode=reset&token=${raw}`;
  await sendMail(user.email, "Reset your PlayNora password",
    `Hi ${user.full_name},\n\nUse this link to choose a new password (valid for 30 minutes):\n${link}\n\nIf you did not ask for this, you can ignore this e-mail.\n\n- PlayNora`);
}

export async function resetPassword(rawToken: string, newPassword: string): Promise<void> {
  const badLink = () => new ApiError("BAD_REQUEST", "This reset link is invalid or has expired. Please request a new one.");
  const hash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  await tx(async (c: PoolClient) => {
    const t = await one<{ user_id: string; expires_at: Date; used_at: Date | null }>(
      "select user_id, expires_at, used_at from password_reset_tokens where token_hash = $1 for update", [sha256Hex(rawToken || "")], c);
    if (!t || t.used_at || t.expires_at.getTime() < Date.now()) throw badLink();
    const user = await one<{ id: string }>("select id from users where id = $1 and status = 'ACTIVE'", [t.user_id], c);
    if (!user) throw badLink();
    await exec("update users set password_hash = $2, updated_at = now() where id = $1", [user.id, hash], c);
    await exec("update password_reset_tokens set used_at = now() where user_id = $1 and used_at is null", [user.id], c);
    await exec("update refresh_tokens set revoked_at = now() where user_id = $1 and revoked_at is null", [user.id], c);
  });
}

export async function loginWithGoogle(accessToken: string): Promise<Session> {
  const p = await verifyGoogleAccessToken(accessToken);
  if (!p.emailVerified || !p.email.trim()) throw new ApiError("INVALID_CREDENTIALS", "Your Google e-mail address is not verified");
  const email = normalizeEmail(p.email);
  let user = (await one<UserRow>("select * from users where google_sub = $1", [p.sub])) ?? (await one<UserRow>("select * from users where email = $1", [email]));
  if (!user) {
    const name = (p.name.trim() || email.slice(0, email.indexOf("@"))).slice(0, 100);
    const hash = await bcrypt.hash(opaqueToken(), BCRYPT_ROUNDS); // nobody knows this password; "Forgot password" lets the user set one
    const id = randomUUID();
    try {
      await exec("insert into users (id, email, password_hash, full_name, google_sub) values ($1, $2, $3, $4, $5)", [id, email, hash, name, p.sub]);
    } catch (e) {
      if (isUniqueViolation(e)) throw new ApiError("CONFLICT", "Please try signing in again");
      throw e;
    }
    user = (await one<UserRow>("select * from users where id = $1", [id]))!;
  } else if (!user.google_sub) {
    await exec("update users set google_sub = $2, updated_at = now() where id = $1", [user.id, p.sub]);
    user.google_sub = p.sub;
  } else if (user.google_sub !== p.sub) {
    throw new ApiError("INVALID_CREDENTIALS", "This e-mail is linked to a different Google account");
  }
  if (user.role === "ADMIN") throw new ApiError("FORBIDDEN", "Administrator accounts must sign in with e-mail and password.");
  if (user.status !== "ACTIVE") throw new ApiError("ACCOUNT_DISABLED", "This account has been blocked. Contact support.");
  return issueSession(user);
}

