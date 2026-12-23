"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import CouponBox from "@/components/CouponBox";
import { COUPON_CODE, couponDiscount } from "@/lib/coupon";
import { useRequireAuth } from "@/context/AuthContext";
import { fmtDate, fmtMoney, fmtTime } from "@/lib/format";
import { bookingService, paymentService } from "@/services/api";
import type { Booking, PaymentOrder, Venue } from "@/types";

interface RazorpayResponse { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }
interface RazorpayFailure { error?: { description?: string } }
interface RazorpayInstance { open: () => void; on: (event: string, cb: (r: RazorpayFailure) => void) => void }
declare global { interface Window { Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance } }

const METHODS: { label: string; rzp: "upi" | "card" | "netbanking" | null }[] = [
  { label: "UPI (GPay, PhonePe, Paytm)", rzp: "upi" },
  { label: "Debit / Credit Card", rzp: "card" },
  { label: "Net Banking", rzp: "netbanking" },
  { label: "Wallet", rzp: null }, // PlayNora wallet is not built yet: shown disabled instead of pretending to work
];

const loadRazorpay = () => new Promise<boolean>((resolve) => {
  if (window.Razorpay) return resolve(true);
  const s = document.createElement("script");
  s.src = "https://checkout.razorpay.com/v1/checkout.js";
  s.onload = () => resolve(true);
  s.onerror = () => resolve(false);
  document.body.appendChild(s);
});

export default function Checkout({ venue, bookingId }: { venue: Venue; bookingId?: string }) {
  const router = useRouter();
  const { user, ready } = useRequireAuth();
  const [booking, setBooking] = useState<Booking | null>(null);
  const [method, setMethod] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [coupon, setCoupon] = useState(false);
  const [testMode, setTestMode] = useState(false);

  useEffect(() => {
    if (!ready || !user) return;
    if (!bookingId) { setLoading(false); return; }
    let alive = true;
    bookingService.get(bookingId).then((r) => {
      if (!alive) return;
      if (r.data?.status === "CONFIRMED") { router.replace(`/confirmed?booking=${r.data.id}`); return; }
      setBooking(r.data); if (r.data) setCoupon(r.data.total < r.data.venueAmount + r.data.platformFee); setErr(r.data ? "" : r.error ?? "Booking not found"); setLoading(false);
    });
    return () => { alive = false; };
  }, [ready, user, bookingId, router]);

  const back = <button className="btn mt-4" onClick={() => router.push(`/venues/${venue.id}`)}>Back to venue</button>;
  if (!ready || !user || loading) return <div className="glass text-center text-white/70">Loading…</div>;
  if (!booking || booking.venue.id !== venue.id) return <div className="glass text-center">{err || "Please choose a date and slot first."} {back}</div>;
  if (booking.status !== "PENDING_PAYMENT") return <div className="glass text-center">This slot hold has expired. Please select the slot again. {back}</div>;

  const off = coupon ? couponDiscount(booking.venueAmount) : 0;
  const total = booking.venueAmount + booking.platformFee - off;

  const pay = async () => {
    setBusy(true); setErr("");
    const order = await paymentService.createOrder(booking.id, coupon ? COUPON_CODE : "");
    if (!order.data) { setErr(order.error ?? "Could not start the payment"); setBusy(false); return; }
    const o: PaymentOrder = order.data;
    setTestMode(o.testMode);
    if (!(await loadRazorpay()) || !window.Razorpay) { setErr("Could not load the payment window. Check your connection and try again."); setBusy(false); return; }
    const rzp = new window.Razorpay({
      key: o.keyId, amount: o.amount, currency: o.currency, order_id: o.orderId, name: "PlayNora",
      description: `${venue.name} · ${booking.slot}`,
      prefill: { name: o.customerName, email: o.customerEmail, method: METHODS[method].rzp ?? undefined },
      theme: { color: "#8b3dff" },
      modal: { ondismiss: () => { setBusy(false); setErr(`Payment not completed. Your slot is held until ${fmtTime(booking.holdExpiresAt)}.`); } },
      handler: async (resp: RazorpayResponse) => {
        const v = await paymentService.verify({ razorpayOrderId: resp.razorpay_order_id, razorpayPaymentId: resp.razorpay_payment_id, razorpaySignature: resp.razorpay_signature });
        if (v.data) router.replace(`/confirmed?booking=${v.data.id}`);
        else { setErr(v.error ?? "We could not verify your payment."); setBusy(false); }
      },
    });
    rzp.on("payment.failed", (r) => { setErr(r.error?.description ?? "Payment failed. You can try again."); setBusy(false); });
    rzp.open();
  };

  return (
    <div className="grid items-start gap-6 md:grid-cols-[1.5fr_1fr]">
      <div className="glass">{METHODS.map((m, i) => {
        const off = m.rzp === null;
        return <button key={m.label} disabled={off} onClick={() => setMethod(i)} className={`flex w-full items-center gap-3 border-b border-white/20 py-4 text-left last:border-0 ${off ? "cursor-not-allowed opacity-40" : ""}`} aria-pressed={method === i}><span className={`h-[18px] w-[18px] rounded-full border-2 ${method === i && !off ? "border-violet bg-violet" : "border-white/60"}`} />{m.label}{off && <span className="ml-auto text-xs">Coming soon</span>}</button>;
      })}</div>
      <div className="glass">
        <b>{venue.name}</b><p className="text-sm text-white/70">{booking.sport ? `${booking.sport} · ` : ""}{fmtDate(booking.date)} · {booking.slot}{booking.session ? "" : " (1 hour)"}</p>
        {booking.session && <p className="mt-1 text-sm font-semibold text-brand">{booking.session.title}</p>}
        {booking.players && booking.players.length > 0 && (
          <div className="mt-3 rounded-xl border border-white/10 bg-white/[.04] p-3 text-sm">
            <p className="text-xs font-bold text-white/60">Players ({booking.players.length})</p>
            <ul className="mt-1.5 space-y-0.5">{booking.players.map((n, i) => <li key={i} className="truncate">{n}</li>)}</ul>
            {booking.contact && <p className="mt-2 border-t border-white/10 pt-2 text-xs text-white/65">Contact: {booking.contact.phone}</p>}
          </div>
        )}
        <div className="mt-3 flex justify-between text-sm"><span>{booking.session && booking.players ? `Entry fee (${fmtMoney(booking.session.fee)} × ${booking.players.length})` : "Venue Booking"}</span><span>{fmtMoney(booking.venueAmount)}</span></div>
        {booking.platformFee > 0 && <div className="flex justify-between py-2 text-sm"><span>Platform Fee</span><span>{fmtMoney(booking.platformFee)}</span></div>}
        {coupon && <div className="flex justify-between text-sm text-green-300"><span>Coupon discount</span><span>−{fmtMoney(off)}</span></div>}
        <CouponBox applied={coupon} onChange={setCoupon} />
        <div className="mb-4 flex justify-between border-t border-white/20 pt-3 text-lg font-extrabold"><span>Total</span><span>{fmtMoney(total)}</span></div>
        {err && <p role="alert" className="mb-3 text-sm text-red-300">{err}</p>}
        <button className="btn w-full" onClick={pay} disabled={busy}>{busy ? "Processing…" : "🔒 Pay Now"}</button>
        <p className="mt-3 text-xs text-white/70">Slot held until {fmtTime(booking.holdExpiresAt)}. Payments are processed securely by Razorpay.{testMode && " Test Mode: no real money is charged."}</p>
      </div>
    </div>
  );
}
