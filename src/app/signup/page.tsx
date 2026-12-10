import { permanentRedirect } from "next/navigation";

/**
 * Old signup URL: the sign-up form now lives on /login (mode=signup).
 * The primary, always-HTTP 308 redirect for /signup is declared in next.config.mjs. This page is only a fallback in case
 * that rule is ever removed; it uses permanentRedirect (308) rather than redirect (temporary 307).
 */
export default function Page({ searchParams }: { searchParams: { next?: string } }) {
  const q = new URLSearchParams({ mode: "signup" });
  if (searchParams.next) q.set("next", searchParams.next);
  permanentRedirect(`/login?${q}`);
}
