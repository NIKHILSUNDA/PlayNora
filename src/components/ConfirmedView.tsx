"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRequireAuth } from "@/context/AuthContext";
import { fmtDate, fmtMoney } from "@/lib/format";
import { bookingService } from "@/services/api";
import type { Booking } from "@/types";

export default function ConfirmedView({ bookingId }: { bookingId?: string }) {
  const { user, ready } = useRequireAuth();
  const [booking, setBooking] = useState<Booking | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!ready || !user) return;
    if (!bookingId) { setLoading(false); return; }
    let alive = true;
    bookingService.get(bookingId).then((r) => { if (alive) { setBooking(r.data); setLoading(false); } });
    return () => { alive = false; };
  }, [ready, user, bookingId]);

  const ok = booking?.status === "CONFIRMED";
  return (
    <div className="bg-page min-h-screen px-[6vw] pb-16 pt-32 text-center">
      {loading ? <p className="text-white/70">Loading…</p> : ok && booking ? (
        <>
          <div className="mx-auto mb-4 grid h-20 w-20 place-items-center rounded-full border-[3px] border-green-400 bg-white text-5xl text-green-500">✓</div>
          <h1 className="text-4xl font-extrabold max-sm:text-3xl">Booking Confirmed!</h1>
          <p className="mb-8 mt-2">{booking.session ? "Your spot in the game is reserved." : "Your venue has been successfully booked."} Reference <b>{booking.reference}</b></p>
          <div className="glass mx-auto max-w-[800px] text-left"><b>{booking.venue.name}</b><p className="text-sm text-white/70">{booking.session ? `${booking.session.title} · ` : ""}{booking.sport ? `${booking.sport} · ` : ""}{fmtDate(booking.date)} · {booking.slot} · {fmtMoney(booking.total)}</p></div>
        </>
      ) : (
        <>
          <h1 className="text-3xl font-extrabold">{booking ? "This booking is not confirmed" : "No booking found"}</h1>
          <p className="mt-2 text-white/70">{booking ? "Payment has not been completed for this booking." : "We couldn’t find that booking."}</p>
        </>
      )}
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link href="/venues" className="btn">Book another venue</Link>
        <Link href="/dashboard" className="btn !bg-white/10 !text-white">My bookings</Link>
      </div>
    </div>
  );
}
