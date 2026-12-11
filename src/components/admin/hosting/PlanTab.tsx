"use client";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import ConfirmDialog from "@/components/admin/ui/ConfirmDialog";
import { EmptyState, ErrorState, Skeleton } from "@/components/admin/ui/States";
import { Toggle } from "@/components/admin/ui/Field";
import { useToast } from "@/components/admin/ui/Toast";
import { useAsync } from "@/hooks/useAdminData";
import { allowedPlayerCounts, durationLabel, fromMinutes, gameTotalPaise, label12, perPersonPrice } from "@/lib/hosting";
import { hostingAdminApi } from "@/services/admin/hosting";
import type { HostingConfigRow, HostingConfigSlot } from "@/types/hosting";
import { venueName } from "@/lib/venueName";

const DURATIONS = [30, 45, 60, 90, 120, 150, 180, 240];
const START_TIMES = Array.from({ length: 48 }, (_, i) => fromMinutes(i * 30));
const key = (r: { venueId: number; sportId: number }) => `${r.venueId}:${r.sportId}`;
const short = venueName;

function SlotRow({ row, slot, onChanged }: { row: HostingConfigRow; slot: HostingConfigSlot; onChanged: () => void }) {
  const toast = useToast();
  const [d, setD] = useState({ start: slot.startTime, dur: String(slot.durationMinutes), active: slot.active });
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState(false);
  const dirty = d.start !== slot.startTime || Number(d.dur) !== slot.durationMinutes || d.active !== slot.active;
  const save = async () => {
    setBusy(true);
    const r = await hostingAdminApi.saveSlot({ id: slot.id, venueId: row.venueId, sportId: row.sportId, startTime: d.start, durationMinutes: Number(d.dur), active: d.active });
    setBusy(false);
    if (r.error) return toast.error(r.fieldErrors ? Object.values(r.fieldErrors)[0] : r.error);
    toast.success("Slot saved"); onChanged();
  };
  return (
    <div className="flex flex-wrap items-end gap-3 rounded-lg bg-white/[.04] p-3">
      <label className="text-xs font-semibold text-white/70">Start<select value={d.start} onChange={(e) => setD({ ...d, start: e.target.value })} className="adm-input mt-1 w-32">{START_TIMES.map((t) => <option key={t} value={t}>{label12(t)}</option>)}</select></label>
      <label className="text-xs font-semibold text-white/70">Length<select value={d.dur} onChange={(e) => setD({ ...d, dur: e.target.value })} className="adm-input mt-1 w-32">{DURATIONS.map((m) => <option key={m} value={m}>{durationLabel(m)}</option>)}</select></label>
      <Toggle checked={d.active} onChange={(v) => setD({ ...d, active: v })} label="Shown to users" />
      <button className="adm-btn-primary" disabled={!dirty || busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
      <button className="adm-btn-danger" aria-label="Delete slot" onClick={() => setDel(true)}><Trash2 size={15} aria-hidden="true" /></button>
      {del && <ConfirmDialog open title="Delete slot" message="Users will no longer see this slot. Games that already used it are not affected." confirmLabel="Delete slot" danger
        onConfirm={async () => { const r = await hostingAdminApi.deleteSlot(slot.id); if (r.error) return toast.error(r.error); toast.success("Slot deleted"); setDel(false); onChanged(); }} onClose={() => setDel(false)} />}
    </div>
  );
}

function AddSlot({ row, onChanged }: { row: HostingConfigRow; onChanged: () => void }) {
  const toast = useToast();
  const [d, setD] = useState({ start: "18:00", dur: "60" });
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    const r = await hostingAdminApi.saveSlot({ venueId: row.venueId, sportId: row.sportId, startTime: d.start, durationMinutes: Number(d.dur), active: true });
    setBusy(false);
    if (r.error) return toast.error(r.fieldErrors ? Object.values(r.fieldErrors)[0] : r.error);
    toast.success("Slot added"); onChanged();
  };
  return (
    <div className="flex flex-wrap items-end gap-3 border-t border-dashed border-white/15 pt-3">
      <label className="text-xs font-semibold text-white/70">New slot starts<select value={d.start} onChange={(e) => setD({ ...d, start: e.target.value })} className="adm-input mt-1 w-32">{START_TIMES.map((t) => <option key={t} value={t}>{label12(t)}</option>)}</select></label>
      <label className="text-xs font-semibold text-white/70">Length<select value={d.dur} onChange={(e) => setD({ ...d, dur: e.target.value })} className="adm-input mt-1 w-32">{DURATIONS.map((m) => <option key={m} value={m}>{durationLabel(m)}</option>)}</select></label>
      <button className="adm-btn-primary" disabled={busy} onClick={add}><Plus size={15} aria-hidden="true" />Add slot</button>
    </div>
  );
}

/** Price according to number of players: one row per player count (min..max). Price per person = target / players, so the total always comes back to the target. */
function PriceTable({ min, max, target, off, setOff }: { min: number; max: number; target: number; off: number[]; setOff: (v: number[]) => void }) {
  const valid = Number.isInteger(min) && Number.isInteger(max) && min >= 2 && max >= min && max <= 100;
  if (!valid) return null;
  const hasTarget = Number.isFinite(target) && target >= 1;
  const flip = (n: number, on: boolean) => setOff(on ? off.filter((x) => x !== n) : [...off, n].sort((a, b) => a - b));
  return (
    <div className="space-y-2">
      <p className="text-xs font-bold uppercase tracking-widest text-white/50">Price according to number of players</p>
      {!hasTarget && <p className="text-sm text-white/55">Enter the target price above to see the price per person for {min} to {max} players.</p>}
      {Array.from({ length: max - min + 1 }, (_, i) => min + i).map((n) => {
        const on = !off.includes(n);
        const pp = hasTarget ? perPersonPrice(target, 60, n) : null;
        const total = pp != null ? pp * n : null;
        const exact = hasTarget && gameTotalPaise(target, 60) === (total ?? 0) * 100;
        return (
          <div key={n} className={`flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg bg-white/[.04] p-3 ${on ? "" : "opacity-55"}`}>
            <div className="w-28"><p className="text-xs font-semibold text-white/60">Number of players</p><p className="text-lg font-extrabold">{n}</p></div>
            <div className="w-40"><p className="text-xs font-semibold text-white/60">Price per person</p><p className="text-lg font-extrabold">{pp != null ? `₹${pp.toLocaleString("en-IN")}` : "—"}</p></div>
            <div className="min-w-[8rem] flex-1"><p className="text-xs font-semibold text-white/60">Total collected</p><p className="text-sm font-bold">{total != null ? `₹${total.toLocaleString("en-IN")}` : "—"}{hasTarget && !exact && <span className="ml-1.5 text-xs font-normal text-amber-300">rounded up</span>}</p></div>
            <Toggle checked={on} onChange={(v) => flip(n, v)} label="Shown to users" />
          </div>
        );
      })}
      {hasTarget && <p className="text-xs text-white/50">Per-person price = target price ÷ players, rounded up to a whole rupee. Longer games scale with their length (a 2-hour game costs 2× the target). Save to apply.</p>}
    </div>
  );
}

function SportCard({ row, onChanged }: { row: HostingConfigRow; onChanged: () => void }) {
  const toast = useToast();
  const [d, setD] = useState({ min: String(row.minPlayers), max: String(row.maxPlayers), courts: String(row.courts), target: row.targetPrice != null ? String(row.targetPrice) : "", enabled: row.configured ? row.enabled : true });
  const [off, setOff] = useState<number[]>(row.disabledCounts);
  const [busy, setBusy] = useState(false);
  const dirty = !row.configured || Number(d.min) !== row.minPlayers || Number(d.max) !== row.maxPlayers || Number(d.courts) !== row.courts || d.enabled !== row.enabled
    || (d.target === "" ? null : Number(d.target)) !== row.targetPrice || off.join() !== [...row.disabledCounts].sort((a, b) => a - b).join();
  const save = async () => {
    const min = Number(d.min), max = Number(d.max), courts = Number(d.courts);
    if (!Number.isInteger(min) || min < 2) return toast.error("Minimum players must be at least 2");
    if (!Number.isInteger(max) || max < min) return toast.error("Maximum players must be at least the minimum");
    if (!Number.isInteger(courts) || courts < 1 || courts > 20) return toast.error("Courts must be between 1 and 20");
    const target = d.target.trim() === "" ? null : Number(d.target);
    if (target !== null && (!Number.isFinite(target) || target < 1)) return toast.error("Target price must be at least ₹1");
    if (d.enabled && target === null) return toast.error("Enter the target price to switch hosting on");
    if (allowedPlayerCounts(min, max, off).length === 0) return toast.error("Keep at least one player count switched on");
    setBusy(true);
    const r = await hostingAdminApi.saveSport({ venueId: row.venueId, sportId: row.sportId, enabled: d.enabled, minPlayers: min, maxPlayers: max, courts, targetPrice: target, disabledCounts: off.filter((n) => n >= min && n <= max) });
    setBusy(false);
    if (r.error) return toast.error(r.fieldErrors ? Object.values(r.fieldErrors)[0] : r.error);
    toast.success(`${short(row.venueName)} · ${row.sportName} saved`); onChanged();
  };
  const live = row.configured && row.enabled && row.targetPrice != null && row.slots.some((s) => s.active);
  return (
    <section className="adm-card space-y-4 p-5" aria-label={`${short(row.venueName)} ${row.sportName}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-extrabold">{short(row.venueName)} <span className="font-normal text-white/60">· {row.sportName}</span></h3>
        <span className={`rounded border px-2.5 py-1 text-[11px] font-bold ${live ? "border-green-400/60 text-green-300" : "border-white/25 text-white/60"}`}>{live ? "Visible to users" : !row.configured ? "Not set up" : !row.enabled ? "Switched off" : row.targetPrice == null ? "Set a target price" : "Add a slot to show it"}</span>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs font-semibold text-white/70">Min players<input type="number" min={2} value={d.min} onChange={(e) => setD({ ...d, min: e.target.value })} className="adm-input mt-1 w-24" /></label>
        <label className="text-xs font-semibold text-white/70">Max players<input type="number" min={2} max={100} value={d.max} onChange={(e) => setD({ ...d, max: e.target.value })} className="adm-input mt-1 w-24" /></label>
        <label className="text-xs font-semibold text-white/70">Courts<input type="number" min={1} max={20} value={d.courts} onChange={(e) => setD({ ...d, courts: e.target.value })} className="adm-input mt-1 w-20" /></label>
        <label className="text-xs font-semibold text-white/70">Target price (₹ total, 1 hour)<input type="number" min={1} value={d.target} onChange={(e) => setD({ ...d, target: e.target.value })} placeholder="e.g. 3600" className="adm-input mt-1 w-40" /></label>
        <Toggle checked={d.enabled} onChange={(v) => setD({ ...d, enabled: v })} label="Hosting on" />
        <button className="adm-btn-primary" disabled={!dirty || busy} onClick={save}>{busy ? "Saving…" : row.configured ? "Save" : "Set up"}</button>
      </div>
      <PriceTable min={Number(d.min)} max={Number(d.max)} target={Number(d.target)} off={off} setOff={setOff} />
      {row.configured ? (
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-widest text-white/50">Slots users can pick</p>
          {row.slots.length === 0 && <p className="text-sm text-white/55">No slots yet. Add the first one below.</p>}
          {row.slots.map((s) => <SlotRow key={`${s.id}:${s.startTime}:${s.durationMinutes}:${s.active}`} row={row} slot={s} onChanged={onChanged} />)}
          <AddSlot row={row} onChanged={onChanged} />
        </div>
      ) : <p className="text-sm text-white/55">Set the player limits, courts and target price first, then add time slots.</p>}
    </section>
  );
}

export default function PlanTab() {
  const { data, loading, error, reload } = useAsync(() => hostingAdminApi.config());
  if (error) return <div className="adm-card"><ErrorState message={error} onRetry={reload} /></div>;
  if (loading && !data) return <div className="space-y-3">{[0, 1].map((i) => <Skeleton key={i} className="h-48" />)}</div>;
  if (!data || data.length === 0) return <div className="adm-card"><EmptyState title="No venue sports yet" hint="Add an active venue with at least one sport first." /></div>;
  return (
    <>
      <p className="mb-4 max-w-2xl text-sm text-white/60">For each venue and sport choose how many players a game may have (<b>min–max</b>, shown to users), how many games can run at the same time (<b>courts</b>), and the <b>target price</b> (the total to collect for a one-hour game). The price per person is worked out from it: target ÷ number of players, for every player count from min to max. Add the time <b>slots</b> users can pick; users only see what you switch on.</p>
      <div className="space-y-4">{data.map((r) => <SportCard key={key(r)} row={r} onChanged={reload} />)}</div>
    </>
  );
}
