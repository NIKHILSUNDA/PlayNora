"use client";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { authService, setSessionLostHandler } from "@/services/api";
import type { AuthSession, User } from "@/types";

export interface AuthResult { error: string | null; fieldErrors?: Record<string, string>; user?: User }
interface Ctx {
  user: User | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<AuthResult>;
  signup: (input: { fullName: string; email: string; password: string; phone?: string }) => Promise<AuthResult>;
  google: (accessToken: string) => Promise<AuthResult>;
  logout: () => Promise<void>;
}
const AuthCtx = createContext<Ctx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    setSessionLostHandler(() => setUser(null));
    authService.refresh().then((s: AuthSession | null) => { if (alive) { setUser(s?.user ?? null); setReady(true); } });
    return () => { alive = false; setSessionLostHandler(null); };
  }, []);

  const finish = useCallback((r: Awaited<ReturnType<typeof authService.login>>): AuthResult => {
    if (r.data) { setUser(r.data.user); return { error: null, user: r.data.user }; }
    return { error: r.error ?? "Something went wrong", fieldErrors: r.fieldErrors };
  }, []);

  const value = useMemo<Ctx>(() => ({
    user, ready,
    login: async (email, password) => finish(await authService.login({ email, password })),
    signup: async (input) => finish(await authService.signup(input)),
    google: async (accessToken) => finish(await authService.google(accessToken)),
    logout: async () => { await authService.logout(); setUser(null); },
  }), [user, ready, finish]);
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAuth() {
  const c = useContext(AuthCtx);
  if (!c) throw new Error("useAuth must be used inside AuthProvider");
  return c;
}

/** Redirects to /login (and back afterwards) once we know there is no session. */
export function useRequireAuth() {
  const auth = useAuth();
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    if (auth.ready && !auth.user) router.replace(`/login?next=${encodeURIComponent(path + window.location.search)}`);
  }, [auth.ready, auth.user, router, path]);
  return auth;
}
