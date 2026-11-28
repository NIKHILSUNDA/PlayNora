"use client";
import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { useAuth } from "@/context/AuthContext";
import type { SessionUser } from "@/types/admin";

type Status = "loading" | "authenticated" | "unauthenticated" | "forbidden";
interface Ctx { user: SessionUser | null; status: Status; login: (email: string, password: string) => Promise<string | null>; logout: () => Promise<void> }
const AuthCtx = createContext<Ctx | null>(null);

/**
 * Admin view of the site-wide session (one login for the whole app). This is UI state only: the server authorises
 * every /api/v1/admin/** request by role, so editing this state in devtools gains nothing.
 */
export function AdminAuthProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const user = useMemo<SessionUser | null>(() => auth.user
    ? { id: auth.user.id, name: auth.user.fullName, email: auth.user.email, phone: auth.user.phone ?? undefined, role: auth.user.role }
    : null, [auth.user]);
  const status: Status = !auth.ready ? "loading" : !user ? "unauthenticated" : user.role === "ADMIN" ? "authenticated" : "forbidden";

  const { login: signIn, logout: signOut } = auth;
  const login = useCallback(async (email: string, password: string) => {
    const r = await signIn(email, password);
    if (r.error) return r.error;
    return r.user?.role === "ADMIN" ? null : "This account does not have administrator access.";
  }, [signIn]);
  const logout = useCallback(async () => { await signOut(); }, [signOut]);

  const value = useMemo(() => ({ user, status, login, logout }), [user, status, login, logout]);
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAdminAuth() {
  const c = useContext(AuthCtx);
  if (!c) throw new Error("useAdminAuth must be used inside AdminAuthProvider");
  return c;
}
