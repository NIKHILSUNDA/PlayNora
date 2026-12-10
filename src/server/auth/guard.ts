import { one } from "../db";
import { ApiError, bearer } from "../http";
import { parseAccessToken, Role } from "./jwt";

export interface AuthUser { id: string; role: Role }

/**
 * Resolves the caller from the Bearer token. A token is accepted only if it is valid, not logged out (denylist) and the
 * account still exists and is ACTIVE; the role is read from the database so changes apply immediately.
 */
export async function authenticate(req: Request): Promise<AuthUser | null> {
  const token = bearer(req);
  if (!token) return null;
  try {
    const t = await parseAccessToken(token);
    const row = await one<{ role: Role; status: string; denied: boolean }>(
      `select u.role, u.status, exists(select 1 from token_denylist d where d.jti = $2) as denied
         from users u where u.id = $1`, [t.userId, t.jti]);
    if (!row || row.denied || row.status !== "ACTIVE") return null;
    return { id: t.userId, role: row.role };
  } catch {
    return null; // invalid/expired token: treated as unauthenticated
  }
}

export async function requireUser(req: Request): Promise<AuthUser> {
  const u = await authenticate(req);
  if (!u) throw new ApiError("UNAUTHORIZED", "Authentication required", undefined, { "WWW-Authenticate": "Bearer" });
  return u;
}

export async function requireAdmin(req: Request): Promise<AuthUser> {
  const u = await requireUser(req);
  if (u.role !== "ADMIN") throw new ApiError("FORBIDDEN", "Access denied");
  return u;
}
