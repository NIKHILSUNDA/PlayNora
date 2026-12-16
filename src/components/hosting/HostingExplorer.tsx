"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { CalendarDays, Clock, MapPin, Plus, Users } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useLive } from "@/hooks/useLive";
import { hostingService } from "@/services/hosting";
import type { HostedGame, MyHosting } from "@/types/hosting";
import CreateGameModal from "./CreateGameModal";
import JoinHostedModal from "./JoinHostedModal";
import { fmtDay, rupees, shortVenue, SportBadge, StatusPill } from "./ui";

function GameCard({ g, onJoin }: { g: HostedGame; onJoin: (g: HostedGame) => void }) {
  const started = g.phase === "LIVE";
  return (
    <li className="flex flex-col rounded-2xl border border-white/20 bg-[#1e0e37]/70 p-5">
      <div className="flex items-start gap-3">
        <SportBadge sport={g.sport} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-lg font-extrabold leading-tight">{g.title}</h3>
          <p className="text-sm text-white/65">{g.sport} · {g.level}</p>
        </div>
        {started && <span className="shrink-0 rounded bg-green-400/15 px-2 py-1 text-[11px] font-bold text-green-300">● LIVE NOW</span>}
      </div>
      <ul className="mt-4 space-y-1.5 text-sm text-white/80">
        <li className="flex items-center gap-2"><CalendarDays size={15} aria-hidden="true" className="shrink-0 text-white/50" />{fmtDay(g.date)}</li>
        <li className="flex items-center gap-2"><Clock size={15} aria-hidden="true" className="shrink-0 text-white/50" />{g.start} – {g.end}</li>
        <li className="flex items-start gap-2"><MapPin size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-white/50" /><span>{shortVenue(g.venue.name)}<span className="block text-xs text-white/50">{g.venue.location}</span></span></li>
        <li className="flex items-center gap-2"><Users size={15} aria-hidden="true" className="shrink-0 text-white/50" />{g.joined}/{g.totalSpots} players · {g.spotsLeft > 0 ? `${g.spotsLeft} ${g.spotsLeft === 1 ? "spot" : "spots"} left` : "Full"}</li>
      </ul>
      {g.description && <p className="mt-3 line-clamp-2 text-xs text-white/60">{g.description}</p>}
      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, (g.joined / g.totalSpots) * 100)}%` }} /></div>
      <div className="mt-4 flex items-center justify-between gap-3 border-t border-white/10 pt-4">
        <span className="min-w-0 text-xs text-white/55"><b className="block text-base text-white">{rupees(g.pricePerPerson)}<span className="text-xs font-normal text-white/55"> /person</span></b><span className="block truncate">Hosted by {g.hostName}</span></span>
        {g.isHost ? <span className="rounded border border-brand px-3 py-2 text-xs font-bold text-brand">You’re hosting</span>
          : started ? <span className="text-xs font-bold text-white/50">In progress</span>
          : g.spotsLeft <= 0 ? <span className="text-xs font-bold text-white/50">Full</span>
          : <div className="text-right">{g.mySeats > 0 && <span className="mb-1 block text-[11px] font-bold text-green-300">✓ You booked {g.mySeats}</span>}<button type="button" onClick={() => onJoin(g)} className="btn !min-h-0 !px-4 !py-2.5">{g.mySeats > 0 ? "Add players" : "Join game"}</button></div>}
      </div>
    </li>
  );
}

function MyGames({ mine, onChanged }: { mine: MyHosting; onChanged: () => void }) {
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const cancel = async (g: HostedGame) => {
    if (!window.confirm(`Cancel “${g.title}”? You have not been charged.`)) return;
    setBusy(g.id); setErr("");
    const r = await hostingService.cancel(g.id);
    setBusy("");
    if (r.error) setErr(r.error); else onChanged();
  };
  const cancelJoin = async (joinId: string, title: string) => {
    if (!window.confirm(`Cancel your booking for “${title}”? It will be refunded to your original payment method.`)) return;
    setBusy(joinId); setErr("");
    const r = await hostingService.cancelJoin(joinId);
    setBusy("");
    if (r.error) setErr(r.error); else onChanged();
  };
  if (!mine.hosted.length && !mine.joined.length) return null;
  return (
    <section className="mt-16 border-t border-white/10 pt-10" aria-labelledby="my-hosted">
      <h2 id="my-hosted" className="text-2xl font-extrabold">Your hosted games</h2>
      {err && <p role="alert" className="mt-3 text-sm text-red-300">{err}</p>}
      {mine.hosted.length > 0 && (
        <ul className="mt-5 grid gap-3">
          {mine.hosted.map((g) => (
            <li key={g.id} className="rounded-2xl border border-white/15 bg-white/[.04] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-extrabold">{g.title}</h3><StatusPill status={g.status} /></div>
              <p className="mt-1 text-sm text-white/65">{g.sport} · {shortVenue(g.venue.name)} · {fmtDay(g.date)}, {g.start} – {g.end}</p>
              <p className="mt-1 text-xs text-white/50">Ref {g.reference}{g.amount ? ` · ${g.hostSeats ?? 1} × ${rupees(g.pricePerPerson)} = ${rupees(g.amount)}` : ""}{g.status === "LIVE" ? ` · ${g.joined}/${g.totalSpots} players` : ""}</p>
              {g.status === "REJECTED" && g.adminNote && <p className="mt-2 text-sm text-red-300">Reason: {g.adminNote}</p>}
              {g.status === "PENDING_APPROVAL" && <p className="mt-2 text-xs text-white/60">We’ll email you a payment link as soon as this is approved.</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                {g.status === "AWAITING_PAYMENT" && <Link href={`/hosting/pay/${g.id}`} className="btn !min-h-0 !px-4 !py-2.5">Pay {g.amount ? rupees(g.amount) : "now"}</Link>}
                {(g.status === "PENDING_APPROVAL" || g.status === "AWAITING_PAYMENT") && <button type="button" disabled={busy === g.id} onClick={() => cancel(g)} className="rounded border border-white/25 px-4 py-2.5 text-xs font-bold text-white/80 transition hover:bg-white/10 disabled:opacity-50">Cancel request</button>}
              </div>
              {g.status === "AWAITING_PAYMENT" && g.payBy && <p className="mt-2 text-xs text-amber-300">Pay before {new Date(g.payBy).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true })} IST</p>}
            </li>
          ))}
        </ul>
      )}
      {mine.joined.length > 0 && (
        <>
          <h3 className="mt-8 text-sm font-bold uppercase tracking-widest text-white/60">Games you joined</h3>
          <ul className="mt-3 grid gap-2">
            {mine.joined.map((j) => (
              <li key={j.joinId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[.03] px-4 py-3 text-sm">
                <span><b>{j.game.title}</b> <span className="text-white/60">· {j.game.sport} · {fmtDay(j.game.date)}, {j.game.start} · {shortVenue(j.game.venue.name)}</span>
                  <span className="mt-1 block text-xs text-white/55">{j.seats} {j.seats === 1 ? "player" : "players"}: {j.names.join(", ")} · paid {rupees(j.amount)}</span></span>
                {j.cancellable && <button type="button" disabled={busy === j.joinId} onClick={() => cancelJoin(j.joinId, j.game.title)} className="rounded border border-white/25 px-3 py-2 text-xs font-bold text-white/80 transition hover:bg-white/10 disabled:opacity-50">Cancel & refund</button>}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export default function HostingExplorer({ initial }: { initial: HostedGame[] | null }) {
  const router = useRouter();
  const { user, ready } = useAuth();
  const [games, setGames] = useState<HostedGame[] | null>(initial);
  const [mine, setMine] = useState<MyHosting | null>(null);
  const [sport, setSport] = useState("All");
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState<HostedGame | null>(null);

  const refresh = useCallback(async () => {
    const [l, m] = await Promise.all([hostingService.live(), user ? hostingService.mine() : Promise.resolve(null)]);
    if (l.data) setGames(l.data);
    if (m?.data) setMine(m.data);
    else if (!user) setMine(null);
  }, [user]);
  // Server-rendered games show instantly; once auth is known, reload so "You're hosting / Joined" flags and "Your hosted games" appear.
  useEffect(() => { if (ready) void refresh(); }, [ready, refresh]);
  useLive(refresh);

  const create = () => { if (ready && !user) return router.push(`/login?next=${encodeURIComponent("/hosting")}`); setCreating(true); };
  const join = (g: HostedGame) => { if (ready && !user) return router.push(`/login?next=${encodeURIComponent("/hosting")}`); setJoining(g); };
  const sports = ["All", ...Array.from(new Set((games ?? []).map((g) => g.sport)))];
  const shown = (games ?? []).filter((g) => sport === "All" || g.sport === sport);

  return (
    <>
      <div className="mt-8 flex flex-wrap items-end justify-between gap-4">
        <h2 className="text-2xl font-extrabold">Live games <span className="ml-1 text-base font-semibold text-white/50">{games ? `(${games.length})` : ""}</span></h2>
        <button type="button" onClick={create} className="btn"><Plus size={16} aria-hidden="true" />Create game</button>
      </div>

      {sports.length > 2 && (
        <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Filter by sport">
          {sports.map((s) => <button key={s} type="button" aria-pressed={sport === s} onClick={() => setSport(s)} className={`rounded-full border px-4 py-2 text-xs font-bold transition ${sport === s ? "border-brand bg-brand text-[#1a1200]" : "border-white/25 text-white/80 hover:border-white/50"}`}>{s}</button>)}
        </div>
      )}

      {games === null ? <p className="mt-10 text-white/70">Loading games…</p>
        : shown.length === 0 ? (
          <div className="mt-8 rounded-2xl border border-dashed border-white/25 p-10 text-center">
            <p className="text-lg font-bold">No live games right now</p>
            <p className="mx-auto mt-2 max-w-md text-sm text-white/65">Use <b>Create game</b> at the top right to host one. Other players can join once it’s confirmed.</p>
          </div>
        ) : (
          <ul className="mt-6 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {shown.map((g) => <GameCard key={g.id} g={g} onJoin={join} />)}
          </ul>
        )}

      {user && mine && <MyGames mine={mine} onChanged={refresh} />}
      {creating && <CreateGameModal onClose={() => setCreating(false)} onCreated={refresh} />}
      {joining && <JoinHostedModal game={joining} onClose={() => setJoining(null)} onJoined={() => { setJoining(null); void refresh(); }} />}
    </>
  );
}
