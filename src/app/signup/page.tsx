import { redirect } from "next/navigation";

/** Old signup URL: the sign-up form now lives on /login (mode=signup). */
export default function Page({ searchParams }: { searchParams: { next?: string } }) {
  const q = new URLSearchParams({ mode: "signup" });
  if (searchParams.next) q.set("next", searchParams.next);
  redirect(`/login?${q}`);
}
