"use client";
import { useState } from "react";
import { COUPON_CODE, isCoupon } from "@/lib/coupon";

export default function CouponBox({ applied, onChange }: { applied: boolean; onChange: (v: boolean) => void }) {
  const [code, setCode] = useState("");
  const [bad, setBad] = useState(false);
  const apply = (value: string) => { const ok = isCoupon(value); setBad(!ok); if (ok) { setCode(""); onChange(true); } };
  if (applied) return (
    <div role="status" className="my-3 flex items-center justify-between rounded-xl border border-green-400/50 bg-green-500/10 p-3 text-sm">
      <span>🎄 <b>{COUPON_CODE}</b> applied: 20% off</span>
      <button type="button" className="text-xs font-bold underline" onClick={() => onChange(false)}>Remove</button>
    </div>
  );
  return (
    <div className="my-3 text-sm">
      <p className="mb-1.5 font-bold">Apply coupon</p>
      <div className="flex gap-2">
        <input value={code} onChange={(e) => { setCode(e.target.value); setBad(false); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); apply(code); } }}
          placeholder="Enter coupon code" aria-label="Coupon code" className="min-w-0 flex-1 rounded-lg border border-white/25 bg-white/5 px-3 py-2 uppercase placeholder:normal-case" />
        <button type="button" className="rounded-lg border border-white/30 px-4 font-bold" onClick={() => apply(code)}>Apply</button>
      </div>
      {bad && <p role="alert" className="mt-1.5 text-red-300">That coupon code is not valid.</p>}
      <div className="mt-2 flex items-center justify-between rounded-xl border border-dashed border-[#ffd978]/70 bg-[#ffd978]/10 p-3">
        <span><b className="text-[#ffd978]">{COUPON_CODE}</b><span className="block text-xs text-white/70">Christmas offer: 20% off</span></span>
        <button type="button" className="rounded-lg bg-[#ffd978] px-4 py-1.5 font-extrabold text-[#3a2208]" onClick={() => apply(COUPON_CODE)}>Apply</button>
      </div>
    </div>
  );
}
