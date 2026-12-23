"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { CalendarDays, CheckCircle2, Clock, MapPin } from "lucide-react";
import { useRequireAuth } from "@/context/AuthContext";
import { hostingService } from "@/services/hosting";
import type { HostedGame } from "@/types/hosting";
import { durationLabel } from "@/lib/hosting";
import CouponBox from "@/components/CouponBox";
import { COUPON_CODE, couponDiscount } from "@/lib/coupon";
import { openCheckout } from "./razorpay";
import { fmtDay, rupees, shortVenue } from "./ui";

/** The page behind the "Pay now" button in the approval e-mail. Only the host can pay. */
export default function HostedPay({ id }: { id: string }) {
  const { user, ready } = useRequireAuth();
  const [coupon, setCoupon] = useState(false);
  const [g, setG] = useState<HostedGame | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [testMode, setTestMode] = useState(false);

  useEffect(() => {
    if (!ready || !user) return;
    let alive = true;
    hostingService.get(id).then((r) => { if (!alive) return; setG(r.data); setErr(r.data ? "" : r.error ?? "Game not found"); setLoading(false); });
    return () => { alive = false; };
  }, [ready, user, id]);

  if (!ready || !user || loading) return <div className="glass text-center text-white/70">Loading…</div>;
  if (!g) return <div className="glass text-center">{err || "Game not found."}<div className="mt-4"><Link href="/hosting" className="btn">Back to Hosting</Link></div></div>;

  const summary = (
    <div className="space-y-2 text-sm">
      <h2 className="text-xl font-extrabold">{g.title}</h2>
      <p className="text-white/65">{g.sport} · {g.level} · {g.totalSpots} players in the game</p>
      <p className="flex items-center gap-2 text-white/80"><CalendarDays size={15} aria-hidden="true" />{fmtDay(g.date)}</p>
      <p className="flex items-center gap-2 text-white/80"><Clock size={15} aria-hidden="true" />{g.start} – {g.end} ({durationLabel(g.durationMinutes)})</p>
      <p className="flex items-center gap-2 text-white/80"><MapPin size={15} aria-hidden="true" />{shortVenue(g.venue.name)}, {g.venue.location}</p>
    </div>
  );

  if (g.status === "LIVE") {
    return <div className="glass space-y-4 text-center"><CheckCircle2 size={56} className="mx-auto text-green-400" aria-hidden="true" /><h2 className="text-2xl font-extrabold">Payment received – you’re live!</h2><div className="text-left">{summary}</div><Link href="/hosting" className="btn">View live games</Link></div>;
  }
  if (g.status !== "AWAITING_PAYMENT") {
    const msg: Record<string, string> = {
      PENDING_APPROVAL: "This request is still waiting for approval. We’ll email you a payment link once it’s approved.",
      EXPIRED: "The payment window for this game has closed, so the venue was released. You can create the game again.",
      REJECTED: "This request was not approved.", CANCELLED: "This game was cancelled.",
    };
    return <div className="glass space-y-4"><div>{summary}</div><p role="status" className="rounded-xl bg-white/[.05] p-3 text-sm">{msg[g.status] ?? "This game is not awaiting payment."}</p><Link href="/hosting" className="btn">Back to Hosting</Link></div>;
  }

  const off = coupon ? couponDiscount(g.amount ?? 0) : 0;

  const pay = async () => {
    setBusy(true); setErr("");
    const order = await hostingService.createOrder(g.id, coupon ? COUPON_CODE : "");
    if (!order.data) { setErr(order.error ?? "Could not start the payment"); setBusy(false); return; }
    setTestMode(order.data.testMode);
    const co = await openCheckout(order.data);
    if (!co.ok) { setErr(co.error); setBusy(false); return; }
    const v = await hostingService.verify(co.response);
    setBusy(false);
    if (v.data) setG(v.data); else setErr(v.error ?? "We could not verify your payment.");
  };

  return (
    <div className="grid items-start gap-6 md:grid-cols-[1.4fr_1fr]">
      <div className="glass">{summary}<p className="mt-3 text-sm text-white/70">Your group: {(g.hostPlayers ?? []).join(", ")}</p><p className="mt-4 rounded-xl bg-white/[.05] p-3 text-xs text-white/65">Once paid, your game goes live on PlayNora and other players can join it.</p></div>
      <div className="glass">
        <div className="flex justify-between text-sm"><span>{rupees(g.pricePerPerson)} × {g.hostSeats ?? 1} {(g.hostSeats ?? 1) === 1 ? "player" : "players"}</span><span>{rupees(g.amount ?? 0)}</span></div>
        {coupon && <div className="flex justify-between text-sm text-green-300"><span>Coupon discount</span><span>−{rupees(off)}</span></div>}
        <CouponBox applied={coupon} onChange={setCoupon} />
        <div className="mb-4 mt-3 flex justify-between border-t border-white/20 pt-3 text-lg font-extrabold"><span>Total</span><span>{rupees((g.amount ?? 0) - off)}</span></div>
        {err && <p role="alert" className="mb-3 text-sm text-red-300">{err}</p>}
        <button className="btn w-full" onClick={pay} disabled={busy}>{busy ? "Processing…" : `🔒 Pay ${rupees((g.amount ?? 0) - off)}`}</button>
        {g.payBy && <p className="mt-3 text-xs text-amber-300">Pay before {new Date(g.payBy).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true })} IST, or the request expires.</p>}
        <p className="mt-2 text-xs text-white/70">Payments are processed securely by Razorpay.{testMode && " Test Mode: no real money is charged."}</p>
      </div>
    </div>
  );
}
