"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import SportLogo, { SPORT_TONE } from "@/components/SportLogo";
import { hostingStatusLabel } from "@/lib/hosting";
import type { Sport } from "@/types";
import { venueName } from "@/lib/venueName";

export const field = "w-full rounded-lg border bg-white/5 px-3.5 py-2.5 text-base text-white outline-none placeholder:text-white/35 focus:border-violet focus:ring-2 focus:ring-violet/30 [color-scheme:dark]";
export const ring = (bad: boolean) => (bad ? "border-red-400/70" : "border-white/20");
export const PHONE_RE = /^[6-9]\d{9}$/;
export const option = "bg-[#1e0e37] text-white";

/** "2026-12-10" -> "Thu, 10 Dec". Built from the string itself, so server and browser always agree. */
export const fmtDay = (ymd: string) => new Date(`${ymd}T12:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
export const shortVenue = venueName;
export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export const SportBadge = ({ sport, size = 44 }: { sport: string; size?: number }) =>
  sport in SPORT_TONE ? <SportLogo sport={sport as Sport} size={size} /> : <span className="grid place-items-center rounded-full bg-white/10 text-xs font-bold" style={{ width: size, height: size }}>{sport.slice(0, 2)}</span>;

const TONE: Record<string, string> = {
  PENDING_APPROVAL: "border-amber-400/50 text-amber-300", AWAITING_PAYMENT: "border-brand text-brand", LIVE: "border-green-400/60 text-green-300",
  REJECTED: "border-red-400/50 text-red-300", CANCELLED: "border-white/25 text-white/60", EXPIRED: "border-white/25 text-white/60",
};
export const StatusPill = ({ status }: { status: string }) =>
  <span className={`inline-block whitespace-nowrap rounded border px-2.5 py-1 text-[11px] font-bold ${TONE[status] ?? TONE.CANCELLED}`}>{hostingStatusLabel[status] ?? status}</span>;

/** Bottom sheet on phones, centred dialog on larger screens. Esc and backdrop close it; focus is moved inside. */
export function Sheet({ title, onClose, children, footer, id }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; id: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    box.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; prev?.focus?.({ preventScroll: true }); };
  }, [onClose]);
  return createPortal(
    <div className="jg-layer jg-fade fixed inset-0 z-[100] flex items-end justify-center overscroll-contain bg-black/75 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={id} className="jg-pop flex max-h-[94dvh] w-full max-w-[520px] flex-col overflow-hidden rounded-t-2xl bg-[#1a0b2e] outline-none ring-1 ring-white/10 sm:max-h-[90dvh] sm:rounded-2xl">
        <header className="relative border-b border-white/10 px-5 py-4 pr-14">
          <h2 id={id} className="text-lg font-extrabold leading-tight">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 grid h-10 w-10 place-items-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white"><X size={20} aria-hidden="true" /></button>
        </header>
        {children}
        {footer && <footer className="border-t border-white/10 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

export const Err = ({ id, msg }: { id: string; msg?: string }) => (msg ? <span id={id} role="alert" className="mt-1.5 block text-xs font-normal text-red-300">{msg}</span> : null);

export function PhoneInput({ value, onChange, bad, errId }: { value: string; onChange: (v: string) => void; bad: boolean; errId: string }) {
  return (
    <span className={`mt-1.5 flex items-stretch overflow-hidden rounded-lg border bg-white/5 transition focus-within:border-violet focus-within:ring-2 focus-within:ring-violet/30 ${ring(bad)}`}>
      <span className="grid place-items-center border-r border-white/15 bg-white/5 px-3.5 text-base font-semibold text-white/80">+91</span>
      <input value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 10))} inputMode="numeric" autoComplete="tel-national" placeholder="10-digit number" aria-invalid={bad} aria-describedby={bad ? errId : undefined} className="min-w-0 flex-1 bg-transparent px-3.5 py-2.5 text-base text-white outline-none placeholder:text-white/35" />
    </span>
  );
}

/** Last 10 digits of a stored phone ("+919876543210" -> "9876543210"), for prefilling. */
export const tenDigits = (p: string | null | undefined) => (p ? p.replace(/\D/g, "").slice(-10) : "");

/** − 3 + control for choosing a number of players/seats. */
export function Stepper({ value, min, max, onChange, label }: { value: number; min: number; max: number; onChange: (n: number) => void; label: string }) {
  const btn = "grid h-11 w-11 place-items-center rounded-lg border border-white/25 text-xl font-bold transition hover:bg-white/10 disabled:opacity-35 disabled:hover:bg-transparent";
  return (
    <div className="mt-1.5 inline-flex items-center gap-4" role="group" aria-label={label}>
      <button type="button" className={btn} disabled={value <= min} onClick={() => onChange(value - 1)} aria-label={`Fewer: ${label}`}>−</button>
      <span className="min-w-[2ch] text-center text-xl font-extrabold tabular-nums" aria-live="polite">{value}</span>
      <button type="button" className={btn} disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={`More: ${label}`}>+</button>
    </div>
  );
}

/** One name field per player. Player 1 is labelled "You" when `firstIsYou`. Shows an error under the list. */
export function PlayerNames({ names, onChange, firstIsYou = true, othersOptional = false, bad, errId }: { names: string[]; onChange: (n: string[]) => void; firstIsYou?: boolean; /** Only player 1 must be named; the other fields may stay empty. */ othersOptional?: boolean; bad: boolean; errId: string }) {
  // A field is marked wrong when it is empty and required, or when a typed name is too short.
  const wrong = (n: string, i: number) => bad && (n.trim().length < 2 && !(othersOptional && i > 0 && n.trim() === ""));
  return (
    <div className="mt-1.5 space-y-2">
      {names.map((n, i) => (
        <input key={i} value={n} maxLength={60} autoComplete={i === 0 ? "name" : "off"} aria-label={`Player ${i + 1} name`} aria-invalid={wrong(n, i)}
          placeholder={i === 0 && firstIsYou ? "Your name" : `Player ${i + 1} name${othersOptional ? " (optional)" : ""}`}
          onChange={(e) => onChange(names.map((x, j) => (j === i ? e.target.value : x)))}
          className={`${field} ${ring(wrong(n, i))} font-normal`} />
      ))}
      <span id={errId} />
    </div>
  );
}

/** Resizes a names list when the number of players changes, keeping what was typed. */
export const resize = (names: string[], n: number): string[] => Array.from({ length: n }, (_, i) => names[i] ?? "");
