"use client";
import { useCallback, useEffect, useState } from "react";
import { Minus, Plus } from "lucide-react";
import PageHeader from "@/components/admin/ui/PageHeader";
import { EmptyState, ErrorState, Skeleton } from "@/components/admin/ui/States";
import { useToast } from "@/components/admin/ui/Toast";
import { useLive } from "@/hooks/useLive";
import { http } from "@/services/admin/http";
import type { SlotBoard, SlotGame } from "@/types/slots";

type Kind = keyof SlotBoard;
const KINDS: [Kind, string][] = [["hosting", "Hosting games"], ["venue", "Venue games"]];
const PHASES: [SlotGame["phase"], string][] = [["LIVE", "Live"], ["UPCOMING", "Upcoming"]];

function GameRow({ game: g, kind, onSaved }: { game: SlotGame; kind: Kind; onSaved: () => Promise<void> }) {
  const toast = useToast();
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const value = draft ?? String(g.offline);
  const max = g.offline + g.left;
  const n = Number(value);
  const valid = value !== "" && Number.isInteger(n) && n >= 0 && n <= max;
  const step = (d: number) => setDraft(String(Math.min(max, Math.max(0, (Number(value) || 0) + d))));
  const save = async () => {
    setBusy(true);
    const r = await http<null>("/admin/slots", { method: "PATCH", body: { kind, id: g.id, offline: n } });
    if (r.error) toast.error(r.error);
    else { toast.success(`${g.title}: ${n} offline ${n === 1 ? "player" : "players"} saved`); await onSaved(); setDraft(null); }
    setBusy(false);
  };
  return (
    <li className="adm-card flex flex-wrap items-center justify-between gap-4 p-4">
      <div className="min-w-[220px] flex-1">
        <p className="font-bold">{g.title}</p>
        <p className="text-sm text-white/60">{g.sport}, {g.venue}</p>
        <p className="text-sm text-white/60">{g.date}, {g.start} to {g.end}</p>
      </div>
      <div className="text-sm">
        <p className={`text-lg font-extrabold ${g.left ? "text-emerald-300" : "text-red-300"}`}>{g.left ? `${g.left} of ${g.total} left` : `Full (${g.total})`}</p>
        <p className="text-white/60">Online {g.online}, offline {g.offline}{kind === "hosting" ? `, host group ${g.host}` : ""}</p>
      </div>
      <div className="flex items-center gap-2">
        <button className="adm-icon-btn" onClick={() => step(-1)} disabled={busy || n <= 0} aria-label={`One less offline player for ${g.title}`}><Minus size={16} /></button>
        <input className="adm-input !w-20 text-center" type="number" min={0} max={max} value={value} onChange={(e) => setDraft(e.target.value)} aria-label={`Offline players for ${g.title}`} />
        <button className="adm-icon-btn" onClick={() => step(1)} disabled={busy || n >= max} aria-label={`One more offline player for ${g.title}`}><Plus size={16} /></button>
        <button className="adm-btn-primary" onClick={save} disabled={busy || !valid || n === g.offline}>{busy ? "Saving…" : "Save"}</button>
      </div>
    </li>
  );
}

export default function SlotsPage() {
  const [data, setData] = useState<SlotBoard | null>(null);
  const [error, setError] = useState("");
  const [kind, setKind] = useState<Kind>("hosting");
  const load = useCallback(async () => {
    const r = await http<SlotBoard>("/admin/slots");
    if (r.data) setData(r.data);
    setError(r.error ?? "");
  }, []);
  useEffect(() => { void load(); }, [load]);
  useLive(load);

  return (
    <>
      <PageHeader title="Slot" description="Track spots for live and upcoming games, and add players who booked on a call." />
      <div className="mb-6 flex flex-wrap gap-2">
        {KINDS.map(([k, label]) => (
          <button key={k} className={kind === k ? "adm-btn-primary" : "adm-btn"} aria-pressed={kind === k} onClick={() => setKind(k)}>
            {label}{data ? ` (${data[k].length})` : ""}
          </button>
        ))}
      </div>
      {error && !data ? <ErrorState message={error} onRetry={load} /> : !data ? <Skeleton className="h-40" /> : (
        <>
          {error && <p role="alert" className="mb-4 text-sm text-red-300">Could not refresh: {error}</p>}
          {PHASES.map(([phase, label]) => {
            const list = data[kind].filter((g) => g.phase === phase);
            return (
              <section key={phase} className="mb-8">
                <h2 className="mb-3 text-lg font-extrabold">{label} ({list.length})</h2>
                {list.length ? <ul className="space-y-3">{list.map((g) => <GameRow key={`${kind}-${g.id}`} game={g} kind={kind} onSaved={load} />)}</ul>
                  : <div className="adm-card"><EmptyState title={`No ${label.toLowerCase()} games`} /></div>}
              </section>
            );
          })}
        </>
      )}
    </>
  );
}
