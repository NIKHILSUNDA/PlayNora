"use client";
import { useState } from "react";
import { Plus, Trash2, Wand2 } from "lucide-react";
import ConfirmDialog from "@/components/admin/ui/ConfirmDialog";
import { EmptyState, ErrorState, Skeleton } from "@/components/admin/ui/States";
import { Toggle } from "@/components/admin/ui/Field";
import { useToast } from "@/components/admin/ui/Toast";
import { useAsync } from "@/hooks/useAdminData";
import { hostingAdminApi } from "@/services/admin/hosting";
import type { HostingConfigPrice, HostingConfigRow } from "@/types/hosting";
import { endTimes, label12, startTimes } from "@/lib/hosting";
import { venueName } from "@/lib/venueName";

const key = (r: { venueId: number; sportId: number }) => `${r.venueId}:${r.sportId}`;
const short = venueName;
const errText = (r: { error?: string | null; fieldErrors?: Record<string, string> | null }) => (r.fieldErrors ? Object.values(r.fieldErrors)[0] : r.error) ?? "Something went wrong";
/** Player counts from min to max. */
const range = (min: number, max: number) => Array.from({ length: Math.max(0, max - min + 1) }, (_, i) => min + i);

function PriceRow({ row, price, onChanged }: { row: HostingConfigRow; price: HostingConfigPrice; onChanged: () => void }) {
  const toast = useToast();
  const [d, setD] = useState({ players: String(price.players), price: String(price.pricePerPerson), active: price.active });
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState(false);
  const dirty = Number(d.players) !== price.players || Number(d.price) !== price.pricePerPerson || d.active !== price.active;
  const outside = price.players < row.minPlayers || price.players > row.maxPlayers;
  const taken = new Set(row.prices.map((p) => p.players));
  const choices = range(row.minPlayers, row.maxPlayers).filter((n) => n === price.players || !taken.has(n));
  if (!choices.includes(Number(d.players))) choices.push(Number(d.players));
  const save = async () => {
    setBusy(true);
    const r = await hostingAdminApi.savePrice({ venueId: row.venueId, sportId: row.sportId, players: Number(d.players), previousPlayers: price.players, pricePerPerson: Number(d.price), active: d.active });
    setBusy(false);
    if (r.error) return toast.error(errText(r));
    toast.success("Price saved"); onChanged();
  };
  return (
    <div className="flex flex-wrap items-end gap-3 rounded-lg bg-white/[.04] p-3">
      <label className="text-xs font-semibold text-white/70">Number of Players
        <select value={d.players} onChange={(e) => setD({ ...d, players: e.target.value })} className="adm-input mt-1 w-40">{choices.sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n}</option>)}</select>
      </label>
      <label className="text-xs font-semibold text-white/70">Price Per Person
        <span className="relative mt-1 block"><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/70">₹</span>
          <input type="number" min={1} value={d.price} onChange={(e) => setD({ ...d, price: e.target.value })} className="adm-input w-40 pl-7" /></span>
      </label>
      <Toggle checked={d.active} onChange={(v) => setD({ ...d, active: v })} label="Shown to users" />
      <button className="adm-btn-primary" disabled={!dirty || busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
      <button className="adm-btn-danger" aria-label="Delete price" onClick={() => setDel(true)}><Trash2 size={15} aria-hidden="true" /></button>
      {outside && <span className="text-xs text-amber-300">Outside min–max, users don’t see it</span>}
      {del && <ConfirmDialog open title="Delete price" message={`Users will no longer be able to host a game of ${price.players} players here. Games that already exist keep their price.`} confirmLabel="Delete" danger
        onConfirm={async () => { const r = await hostingAdminApi.deletePrice(row.venueId, row.sportId, price.players); if (r.error) return toast.error(r.error); toast.success("Price deleted"); setDel(false); onChanged(); }} onClose={() => setDel(false)} />}
    </div>
  );
}

function AddPrice({ row, onChanged }: { row: HostingConfigRow; onChanged: () => void }) {
  const toast = useToast();
  const free = range(row.minPlayers, row.maxPlayers).filter((n) => !row.prices.some((p) => p.players === n));
  const [d, setD] = useState({ players: "", price: "" });
  const [busy, setBusy] = useState(false);
  const [total, setTotal] = useState("");
  const players = free.includes(Number(d.players)) ? d.players : String(free[0] ?? "");
  const add = async () => {
    const price = Number(d.price);
    if (!players) return toast.error("Every player count already has a price");
    if (!Number.isFinite(price) || price < 1) return toast.error("Enter a price of at least ₹1 per person");
    setBusy(true);
    const r = await hostingAdminApi.savePrice({ venueId: row.venueId, sportId: row.sportId, players: Number(players), pricePerPerson: price, active: true });
    setBusy(false);
    if (r.error) return toast.error(errText(r));
    toast.success("Price added"); setD({ players: "", price: "" }); onChanged();
  };
  const fill = async () => {
    const t = Number(total);
    if (!Number.isFinite(t) || t < 1) return toast.error("Enter the venue price per hour");
    setBusy(true);
    const r = await hostingAdminApi.fillPrices({ venueId: row.venueId, sportId: row.sportId, venueTotal: t });
    setBusy(false);
    if (r.error) return toast.error(errText(r));
    toast.success(`Prices set for ${row.minPlayers}–${row.maxPlayers} players`); setTotal(""); onChanged();
  };
  return (
    <div className="space-y-3 border-t border-dashed border-white/15 pt-3">
      {free.length > 0 && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs font-semibold text-white/70">Number of Players
            <select value={players} onChange={(e) => setD({ ...d, players: e.target.value })} className="adm-input mt-1 w-40">{free.map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
          <label className="text-xs font-semibold text-white/70">Price Per Person
            <input type="number" min={1} value={d.price} onChange={(e) => setD({ ...d, price: e.target.value })} placeholder="e.g. 400" className="adm-input mt-1 w-40" /></label>
          <button className="adm-btn-primary" disabled={busy} onClick={add}><Plus size={15} aria-hidden="true" />Add price</button>
        </div>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs font-semibold text-white/70">Venue price for 1 hour (₹)
          <input type="number" min={1} value={total} onChange={(e) => setTotal(e.target.value)} placeholder="e.g. 2400" className="adm-input mt-1 w-40" /></label>
        <button className="adm-btn-primary" disabled={busy} onClick={fill} title="Price per person = venue price ÷ players, rounded up"><Wand2 size={15} aria-hidden="true" />Fill all {row.minPlayers}–{row.maxPlayers} players</button>
        <p className="max-w-xs text-xs text-white/50">Splits the venue price between the players for every count. Existing rows are overwritten.</p>
      </div>
    </div>
  );
}

function SportCard({ row, onChanged }: { row: HostingConfigRow; onChanged: () => void }) {
  const toast = useToast();
  const [d, setD] = useState({ min: String(row.minPlayers), max: String(row.maxPlayers), courts: String(row.courts), startTime: row.startTime, endTime: row.endTime, enabled: row.configured ? row.enabled : true });
  const [busy, setBusy] = useState(false);
  const starts = startTimes(row.venueOpen, row.venueClose);
  const ends = endTimes(row.venueClose, d.startTime, Infinity);
  if (!starts.includes(d.startTime)) starts.push(d.startTime);
  if (!ends.includes(d.endTime)) ends.push(d.endTime);
  // Moving the start time keeps the end time if it is still at least an hour later, otherwise it moves to the first valid end.
  const setStart = (t: string) => { const e = endTimes(row.venueClose, t, Infinity); setD((x) => ({ ...x, startTime: t, endTime: e.includes(x.endTime) ? x.endTime : (e[e.length - 1] ?? x.endTime) })); };
  const dirty = !row.configured || Number(d.min) !== row.minPlayers || Number(d.max) !== row.maxPlayers || Number(d.courts) !== row.courts || d.startTime !== row.startTime || d.endTime !== row.endTime || d.enabled !== row.enabled;
  const save = async () => {
    const min = Number(d.min), max = Number(d.max), courts = Number(d.courts);
    if (!Number.isInteger(min) || min < 2) return toast.error("Minimum players must be at least 2");
    if (!Number.isInteger(max) || max < min) return toast.error("Maximum players must be at least the minimum");
    if (!Number.isInteger(courts) || courts < 1 || courts > 20) return toast.error("Courts must be between 1 and 20");
    setBusy(true);
    const r = await hostingAdminApi.saveSport({ venueId: row.venueId, sportId: row.sportId, enabled: d.enabled, minPlayers: min, maxPlayers: max, courts, startTime: d.startTime, endTime: d.endTime });
    setBusy(false);
    if (r.error) return toast.error(errText(r));
    toast.success(`${short(row.venueName)} · ${row.sportName} saved`); onChanged();
  };
  const shown = row.prices.filter((p) => p.active && p.players >= row.minPlayers && p.players <= row.maxPlayers).length;
  const live = row.configured && row.enabled && shown > 0;
  return (
    <section className="adm-card space-y-4 p-5" aria-label={`${short(row.venueName)} ${row.sportName}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-extrabold">{short(row.venueName)} <span className="font-normal text-white/60">· {row.sportName}</span></h3>
        <span className={`rounded border px-2.5 py-1 text-[11px] font-bold ${live ? "border-green-400/60 text-green-300" : "border-white/25 text-white/60"}`}>{live ? "Visible to users" : !row.configured ? "Not set up" : !row.enabled ? "Switched off" : "Add a price to show it"}</span>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs font-semibold text-white/70">Min players<input type="number" min={2} value={d.min} onChange={(e) => setD({ ...d, min: e.target.value })} className="adm-input mt-1 w-32" /></label>
        <label className="text-xs font-semibold text-white/70">Max players<input type="number" min={2} max={100} value={d.max} onChange={(e) => setD({ ...d, max: e.target.value })} className="adm-input mt-1 w-32" /></label>
        <label className="text-xs font-semibold text-white/70">Courts<input type="number" min={1} max={20} value={d.courts} onChange={(e) => setD({ ...d, courts: e.target.value })} className="adm-input mt-1 w-28" /></label>
        <Toggle checked={d.enabled} onChange={(v) => setD({ ...d, enabled: v })} label="Hosting on" />
        <button className="adm-btn-primary" disabled={!dirty || busy} onClick={save}>{busy ? "Saving…" : row.configured ? "Save" : "Set up"}</button>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs font-semibold text-white/70">Start time
          <select value={d.startTime} onChange={(e) => setStart(e.target.value)} className="adm-input mt-1 w-40">{starts.map((t) => <option key={t} value={t}>{label12(t)}</option>)}</select></label>
        <label className="text-xs font-semibold text-white/70">End time
          <select value={d.endTime} onChange={(e) => setD({ ...d, endTime: e.target.value })} className="adm-input mt-1 w-40">{ends.map((t) => <option key={t} value={t}>{label12(t)}</option>)}</select></label>
        <p className="max-w-sm text-xs text-white/50">Users can only pick start and end times inside this window. The venue is open {label12(row.venueOpen)} – {label12(row.venueClose)}.</p>
      </div>
      {row.configured ? (
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-widest text-white/50">Price according to number of players</p>
          {row.prices.length === 0 && <p className="text-sm text-white/55">No prices yet. Add one below, or fill every player count from the venue price.</p>}
          {row.prices.map((p) => <PriceRow key={`${p.players}:${p.pricePerPerson}:${p.active}:${row.minPlayers}:${row.maxPlayers}`} row={row} price={p} onChanged={onChanged} />)}
          <AddPrice key={`${row.minPlayers}:${row.maxPlayers}:${row.prices.length}`} row={row} onChanged={onChanged} />
        </div>
      ) : <p className="text-sm text-white/55">Set the player limits and courts first, then add the price per person for each number of players.</p>}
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
      <p className="mb-4 max-w-2xl text-sm text-white/60">For each venue and sport choose how many players a game may have (<b>min–max</b>), how many games can run at the same time (<b>courts</b>), and the <b>price per person for one hour</b> for every number of players. Users pick the number of players, choose their own time and hours, and pay <b>price × hours</b> per person.</p>
      <div className="space-y-4">{data.map((r) => <SportCard key={key(r)} row={r} onChanged={reload} />)}</div>
    </>
  );
}
