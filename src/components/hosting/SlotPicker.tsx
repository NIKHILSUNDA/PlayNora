"use client";
import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, X } from "lucide-react";
import { buildBlock, durationLabel, label12 } from "@/lib/hosting";
import type { HostingSlot } from "@/types/hosting";
import { field, ring, rupees } from "./ui";

export type SlotState = "ok" | "soon" | "full";

const toBlock = (s: HostingSlot) => ({ id: s.id, start: s.start, durationMinutes: s.durationMinutes, pricePerPerson: s.pricePerPerson });

/**
 * Dropdown-style multi-select for time slots. Choose one slot, or several that run back-to-back: together they are ONE game
 * (first start, total length, summed price). The chosen slots are shown on the button and as removable chips.
 * Slots that start too soon (inside the minimum notice) or are already booked are listed but cannot be picked.
 */
export default function SlotPicker({ slots, states, value, onChange, bad, id }: {
  slots: HostingSlot[]; states: Map<number, SlotState>; value: number[]; onChange: (ids: number[]) => void; bad: boolean; id: string;
}) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const picked = value.map((v) => slots.find((s) => s.id === v)).filter((s): s is HostingSlot => !!s);
  const block = buildBlock(picked.map(toBlock)).block;

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent | TouchEvent) => { if (root.current && !root.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("touchstart", away);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("touchstart", away); };
  }, [open]);

  const change = (ids: number[], removing: boolean) => {
    if (ids.length === 0) { setMsg(""); return onChange([]); }
    const r = buildBlock(ids.map((i) => toBlock(slots.find((s) => s.id === i)!)));
    if (!r.block) { setMsg(removing ? "Remove slots from the start or end of your selection." : r.error ?? ""); return; }
    setMsg(""); onChange(r.block.ids);
  };
  const toggle = (s: HostingSlot) => {
    const on = value.includes(s.id);
    change(on ? value.filter((x) => x !== s.id) : [...value, s.id], on);
  };

  const summary = block ? `${label12(block.start)} – ${label12(block.end)} · ${picked.length} ${picked.length === 1 ? "slot" : "slots"}` : "Select time slot(s)";
  const listId = `${id}-list`;

  return (
    <div ref={root} onKeyDown={(e) => { if (e.key === "Escape" && open) { e.nativeEvent.stopPropagation(); setOpen(false); } }}>
      <button type="button" id={id} aria-haspopup="listbox" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((o) => !o)}
        className={`${field} ${ring(bad)} mt-1.5 flex items-center justify-between gap-3 text-left font-normal ${block ? "" : "text-white/55"}`}>
        <span className="min-w-0 truncate">{summary}</span>
        <ChevronDown size={18} aria-hidden="true" className={`shrink-0 text-white/60 transition ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="mt-2 overflow-hidden rounded-lg border border-white/20 bg-[#22113d]">
          <ul id={listId} role="listbox" aria-multiselectable="true" aria-label="Time slots" className="max-h-64 divide-y divide-white/10 overflow-y-auto overscroll-contain">
            {slots.map((s) => {
              const st = states.get(s.id) ?? "ok";
              const on = value.includes(s.id);
              return (
                <li key={s.id} role="option" aria-selected={on} aria-disabled={st !== "ok"}>
                  <button type="button" disabled={st !== "ok"} onClick={() => toggle(s)}
                    className={`flex w-full items-center gap-3 px-3.5 py-3 text-left text-sm transition disabled:cursor-not-allowed disabled:opacity-45 ${on ? "bg-brand/15" : "hover:bg-white/[.06]"}`}>
                    <span aria-hidden="true" className={`grid h-5 w-5 shrink-0 place-items-center rounded border ${on ? "border-brand bg-brand text-[#1a1200]" : "border-white/40"}`}>{on && <Check size={14} strokeWidth={3} />}</span>
                    <span className="min-w-0 flex-1"><b>{label12(s.start)} – {label12(s.end)}</b><span className="ml-2 text-xs text-white/55">{durationLabel(s.durationMinutes)}</span></span>
                    <span className="shrink-0 text-xs font-bold">{st === "ok" ? `${rupees(s.pricePerPerson)}/person` : st === "full" ? "Booked" : "Too soon"}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="flex items-center justify-between gap-3 border-t border-white/10 px-3.5 py-2.5">
            <span className="text-xs text-white/55">Pick one slot, or several back-to-back.</span>
            <button type="button" onClick={() => setOpen(false)} className="rounded border border-white/30 px-3 py-1.5 text-xs font-bold transition hover:bg-white/10">Done</button>
          </div>
        </div>
      )}

      {msg && <p role="status" className="mt-1.5 text-xs text-amber-300">{msg}</p>}

      {picked.length > 0 && (
        <div className="mt-2.5">
          <ul className="flex flex-wrap gap-2" aria-label="Selected time slots">
            {picked.map((s, i) => {
              const removable = picked.length === 1 || i === 0 || i === picked.length - 1;
              return (
                <li key={s.id} className="inline-flex items-center gap-1.5 rounded-full border border-brand/60 bg-brand/10 py-1 pl-3 pr-1.5 text-xs font-bold">
                  {label12(s.start)} – {label12(s.end)}
                  <button type="button" disabled={!removable} onClick={() => change(value.filter((x) => x !== s.id), true)} aria-label={`Remove ${label12(s.start)} slot`}
                    className="grid h-6 w-6 place-items-center rounded-full text-white/70 transition hover:bg-white/15 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent"><X size={14} aria-hidden="true" /></button>
                </li>
              );
            })}
          </ul>
          {block && <p className="mt-2 text-xs text-white/65">Game time <b className="text-white">{label12(block.start)} – {label12(block.end)}</b> ({durationLabel(block.durationMinutes)}) · <b className="text-white">{rupees(block.pricePerPerson)}</b> per person</p>}
        </div>
      )}
      <span className="sr-only" aria-live="polite">{block ? `Selected ${summary}` : ""}</span>
    </div>
  );
}
