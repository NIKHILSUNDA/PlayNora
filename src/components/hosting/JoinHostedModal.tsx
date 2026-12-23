"use client";
import { useState } from "react";
import { CalendarDays, Clock, MapPin } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { MAX_SEATS_PER_JOIN } from "@/lib/hosting";
import { hostingService } from "@/services/hosting";
import type { HostedGame } from "@/types/hosting";
import CouponBox from "@/components/CouponBox";
import { COUPON_CODE, couponDiscount } from "@/lib/coupon";
import { openCheckout } from "./razorpay";
import { Err, fmtDay, PHONE_RE, PhoneInput, PlayerNames, resize, rupees, Sheet, shortVenue, Stepper, tenDigits } from "./ui";

/** Choose how many players, name each one, and pay for them. Seats are held for a few minutes while the payment window is open. */
export default function JoinHostedModal({ game: g, onClose, onJoined }: { game: HostedGame; onClose: () => void; onJoined: (g: HostedGame) => void }) {
  const { user } = useAuth();
  const maxSeats = Math.max(1, Math.min(g.spotsLeft, MAX_SEATS_PER_JOIN));
  const [coupon, setCoupon] = useState(false);
  const [names, setNames] = useState<string[]>([user?.fullName ?? ""]);
  const [phone, setPhone] = useState(tenDigits(user?.phone));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const seats = names.length;
  const total = g.pricePerPerson * seats;
  const namesBad = tried && names.some((n) => n.trim().length < 2);
  const phoneBad = tried && !PHONE_RE.test(phone);

  const pay = async (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true); setErr("");
    if (names.some((n) => n.trim().length < 2) || !PHONE_RE.test(phone)) return;
    setBusy(true);
    const order = await hostingService.join(g.id, { phone: `+91${phone}`, names: names.map((n) => n.trim()), coupon: coupon ? COUPON_CODE : "" });
    if (!order.data) { setBusy(false); setErr(order.fieldErrors ? Object.values(order.fieldErrors)[0] : order.error ?? "Could not reserve your seats. Please try again."); return; }
    const co = await openCheckout(order.data);
    if (!co.ok) { setBusy(false); setErr(co.error); return; }
    const v = await hostingService.verify(co.response);
    setBusy(false);
    if (v.data) return onJoined(v.data);
    setErr(v.error ?? "We could not confirm your payment. If money was deducted it will be refunded automatically.");
  };

  return (
    <Sheet id="join-hosted-title" title={`Join ${g.title}`} onClose={onClose} footer={<>
      {err && <p role="alert" className="mb-3 text-sm text-red-300">{err}</p>}
      <button type="submit" form="join-hosted-form" disabled={busy || g.spotsLeft <= 0} className="btn w-full">{busy ? "Processing…" : `🔒 Pay ${rupees(total - (coupon ? couponDiscount(total) : 0))} & join`}</button>
    </>}>
      <form id="join-hosted-form" onSubmit={pay} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4">
        <div className="rounded-xl bg-white/[.05] p-3.5 text-sm">
          <p className="font-bold">{g.sport} · {g.level}</p>
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold text-white/80">
            <span className="inline-flex items-center gap-1.5"><CalendarDays size={14} aria-hidden="true" />{fmtDay(g.date)}</span>
            <span className="inline-flex items-center gap-1.5"><Clock size={14} aria-hidden="true" />{g.start} – {g.end}</span>
            <span className="inline-flex items-center gap-1.5"><MapPin size={14} aria-hidden="true" />{shortVenue(g.venue.name)}</span>
          </p>
          <p className="mt-2 text-xs text-white/60">Hosted by {g.hostName} · {g.spotsLeft} {g.spotsLeft === 1 ? "spot" : "spots"} left · {rupees(g.pricePerPerson)} per person</p>
        </div>

        <div className="text-sm font-bold">How many players?
          <Stepper value={seats} min={1} max={maxSeats} onChange={(n) => setNames((p) => resize(p, n))} label="players to book" />
          <span className="block text-xs font-normal text-white/55">Book for yourself and your friends. Each player needs a name.</span>
        </div>
        <div className="text-sm font-bold">Player names
          <PlayerNames names={names} onChange={setNames} bad={namesBad} errId="jh-n" />
          <Err id="jh-n2" msg={namesBad ? "Enter a name (2+ characters) for every player" : undefined} />
        </div>
        <label className="block text-sm font-bold">Your mobile number
          <PhoneInput value={phone} onChange={setPhone} bad={phoneBad} errId="jh-p" />
          <Err id="jh-p" msg={phoneBad ? "Enter a valid 10-digit mobile number" : undefined} />
        </label>

        <div className="rounded-xl bg-white/[.05] p-3.5 text-sm">
          <div className="flex justify-between"><span className="text-white/70">{rupees(g.pricePerPerson)} × {seats} {seats === 1 ? "player" : "players"}</span><span>{rupees(total)}</span></div>
          {coupon && <div className="flex justify-between text-sm text-green-300"><span>Coupon discount</span><span>−{rupees(couponDiscount(total))}</span></div>}
        <CouponBox applied={coupon} onChange={setCoupon} />
          <div className="mt-3 flex justify-between border-t border-white/15 pt-3 text-base font-extrabold"><span>Total</span><span>{rupees(total - (coupon ? couponDiscount(total) : 0))}</span></div>
          <p className="mt-2 text-xs text-white/55">Your seats are held for a few minutes while you pay. Payments are processed securely by Razorpay. The host receives your name and number.</p>
        </div>
      </form>
    </Sheet>
  );
}
