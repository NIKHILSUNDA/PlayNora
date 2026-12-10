"use client";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRequireAuth } from "@/context/AuthContext";
import { fmtDate, fmtMoney } from "@/lib/format";
import { bookingService } from "@/services/api";
import type { Booking, BookingStatus } from "@/types";

const BADGE: Record<BookingStatus, string> = {
  CONFIRMED: "border-green-400 text-green-300",
  PENDING_PAYMENT: "border-brand text-brand",
  EXPIRED: "border-white/30 text-white/60",
  CANCELLED: "border-white/30 text-white/60",
};
const LABEL: Record<BookingStatus, string> = { CONFIRMED: "Confirmed", PENDING_PAYMENT: "Awaiting payment", EXPIRED: "Expired", CANCELLED: "Cancelled" };

export default function Dashboard() {
  const { user, ready } = useRequireAuth();
  const [items, setItems] = useState<Booking[]>([]);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (p: number) => {
    setLoading(true); setError("");
    const r = await bookingService.mine(p, 10);
    setLoading(false);
    if (!r.data) { setError(r.error ?? "Could not load bookings"); return; }
    const d = r.data;
    setItems((prev) => (p === 0 ? d.items : [...prev, ...d.items]));
    setPage(d.page); setTotalPages(d.totalPages);
  }, []);

  useEffect(() => { if (user) load(0); }, [user, load]);

  if (!ready || !user) return <div className="bg-page min-h-screen px-[6vw] pt-32 text-center text-white/70">Loading…</div>;
  return (
    <div className="bg-page min-h-screen px-[6vw] pb-16 pt-28">
      <section className="relative mb-8 h-[250px] overflow-hidden rounded-2xl border border-white/10 sm:h-[320px]">
        <Image src="/images/dash.jpg" alt="A football boot resting on a match ball on the grass" fill priority sizes="(max-width: 1024px) 100vw, 1200px" className="object-cover" style={{ objectPosition: "50% 64%" }} />
        <div className="absolute inset-0 bg-gradient-to-r from-[#120824]/90 via-[#120824]/55 to-transparent" aria-hidden="true" />
        <div className="relative flex h-full flex-col justify-end p-6 sm:p-10">
          <p className="text-xs font-semibold tracking-[.25em] text-brand">— WELCOME BACK</p>
          <h1 className="mt-2 text-[clamp(38px,6vw,68px)] font-extrabold leading-none tracking-tight">Your <span className="block font-serif italic text-brand">Dashboard</span></h1>
        </div>
      </section>
      <div className="grid items-start gap-6 md:grid-cols-[1fr_2fr]">
        <div className="glass">
          <p className="text-xs font-bold text-white/60">Signed in as</p>
          <p className="mt-1 text-xl font-extrabold">{user.fullName}</p>
          <p className="text-sm text-white/70">{user.email}</p>
          {user.phone && <p className="text-sm text-white/70">{user.phone}</p>}
          <Link href="/venues" className="btn mt-5 w-full">Book a venue</Link>
        </div>
        <div>
          <h2 className="mb-3 text-xl font-extrabold">Booking history</h2>
          {error && <p role="alert" className="glass mb-4 text-sm text-red-300">{error}</p>}
          {!loading && !error && items.length === 0 && <div className="glass py-8 text-center text-white/70">No bookings yet. <Link href="/venues" className="text-brand underline">Find a venue</Link></div>}
          {items.map((b) => (
            <div key={b.id} className="glass mb-4 flex flex-wrap items-center justify-between gap-3 !p-4">
              <div>
                <b>{b.venue.name}</b>
                <p className="text-sm text-white/70">{b.sport ? `${b.sport} · ` : ""}{fmtDate(b.date)} · {b.slot} · {fmtMoney(b.total)}</p>
                <p className="text-xs text-white/50">Ref {b.reference}</p>
              </div>
              <div className="flex items-center gap-3">
                <span className={`rounded border px-3 py-1 text-xs ${BADGE[b.status]}`}>{LABEL[b.status]}</span>
                {b.status === "PENDING_PAYMENT" && <Link href={`/book/${b.venue.id}?booking=${b.id}`} className="text-sm text-brand underline">Pay now</Link>}
              </div>
            </div>
          ))}
          {loading && <p className="text-sm text-white/70">Loading…</p>}
          {!loading && page + 1 < totalPages && <button className="btn mt-2" onClick={() => load(page + 1)}>Load more</button>}
        </div>
      </div>
    </div>
  );
}
