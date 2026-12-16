"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Clock } from "lucide-react";
import JoinGameModal from "@/components/JoinGameModal";
import { SessionCard, dayLabel, range } from "@/components/VenueSessions";
import type { GameWithVenue } from "@/data/sessions";
import { useLive } from "@/hooks/useLive";
import { sessionService } from "@/services/api";
import { venueName } from "@/lib/venueName";

type Tab = "live" | "upcoming";
const TABS: { id: Tab; label: string }[] = [{ id: "live", label: "Live now" }, { id: "upcoming", label: "Upcoming" }];
const shortName = venueName;
const chip = (on: boolean) => `rounded-full border px-4 py-2 text-xs font-bold uppercase tracking-wide transition ${on ? "border-brand bg-brand text-[#1a1200]" : "border-white/25 bg-white/5 text-white/80 hover:border-white/50"}`;

/** All live and upcoming games of every venue, filterable by availability and venue. Cards are the same as on a venue page. */
export default function GamesExplorer({ initial = null }: { initial?: GameWithVenue[] | null }) {
  // `initial` is rendered on the server so crawlers (and slow connections) see the games without waiting for JavaScript.
  const [all, setAll] = useState<GameWithVenue[] | null>(initial);
  const [loadErr, setLoadErr] = useState("");
  const [tab, setTab] = useState<Tab>("live");
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [venueId, setVenueId] = useState("all");
  const [now, setNow] = useState<Date | null>(null);
  const [joining, setJoining] = useState<GameWithVenue | null>(null);
  useEffect(() => setNow(new Date()), []);
  useEffect(() => {
    let alive = true;
    sessionService.all().then((r) => { if (!alive) return; if (r.data) setAll(r.data); else setLoadErr(r.error ?? "Could not load games"); });
    return () => { alive = false; };
  }, []);
  useLive(() => sessionService.all().then((r) => { if (r.data) setAll(r.data); }));

  const venues = useMemo(() => {
    const m = new Map<string, string>();
    (all ?? []).forEach((g) => m.set(g.venue.id, shortName(g.venue.name)));
    return Array.from(m, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [all]);
  const filtered = useMemo(() => (all ?? []).filter((g) => (venueId === "all" || g.venue.id === venueId) && (!onlyAvailable || g.total - g.joined > 0)), [all, venueId, onlyAvailable]);
  const liveList = filtered.filter((g) => g.phase === "LIVE");
  const upcomingList = filtered.filter((g) => g.phase === "UPCOMING");
  const list = tab === "live" ? liveList : upcomingList;
  const closeJoin = useCallback(() => setJoining(null), []);
  const filtering = onlyAvailable || venueId !== "all";

  const onTabKey = (e: React.KeyboardEvent) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const next: Tab = e.key === "Home" ? "live" : e.key === "End" ? "upcoming" : tab === "live" ? "upcoming" : "live";
    setTab(next);
    document.getElementById(`games-tab-${next}`)?.focus();
  };

  return (
    <section className="mt-8" aria-label="Games">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex gap-2" role="group" aria-label="Availability">
          <button type="button" aria-pressed={!onlyAvailable} onClick={() => setOnlyAvailable(false)} className={chip(!onlyAvailable)}>All games</button>
          <button type="button" aria-pressed={onlyAvailable} onClick={() => setOnlyAvailable(true)} className={chip(onlyAvailable)}>Available</button>
        </div>
        <label className="sr-only" htmlFor="games-venue">Venue</label>
        <select id="games-venue" value={venueId} onChange={(e) => setVenueId(e.target.value)} className="min-w-[200px] rounded-full border border-white/25 bg-white/5 px-4 py-2 text-xs font-bold uppercase tracking-wide text-white outline-none [color-scheme:dark] focus:border-violet focus:ring-2 focus:ring-violet/30 max-sm:w-full">
          <option value="all">All venues</option>
          {venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
      </div>

      <div role="tablist" aria-label="Game type" onKeyDown={onTabKey} className="mt-7 flex gap-8 border-b border-white/15 max-sm:gap-6">
        {TABS.map((t) => {
          const on = tab === t.id;
          return (
            <button key={t.id} id={`games-tab-${t.id}`} type="button" role="tab" aria-selected={on} aria-controls="games-panel" tabIndex={on ? 0 : -1} onClick={() => setTab(t.id)}
              className={`group relative -mb-px inline-flex items-center gap-2.5 pb-3.5 text-base font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet max-sm:text-[15px] ${on ? "text-white" : "text-white/50 hover:text-white/80"}`}>
              {t.id === "live"
                ? <span className="relative grid h-2.5 w-2.5 place-items-center" aria-hidden="true"><span className={`absolute inset-0 rounded-full bg-red-500 ${on ? "vn-ping" : "hidden"}`} /><span className={`h-2.5 w-2.5 rounded-full ${on ? "bg-red-500" : "bg-white/40"}`} /></span>
                : <Clock size={16} aria-hidden="true" />}
              {t.label}
              <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-extrabold leading-none transition-colors ${on ? "bg-brand text-[#1a1200]" : "bg-white/10 text-white/60"}`}>{all === null ? "–" : t.id === "live" ? liveList.length : upcomingList.length}</span>
              <span aria-hidden="true" className={`absolute inset-x-0 bottom-0 h-[3px] origin-left rounded-full bg-brand transition-transform duration-300 ease-out ${on ? "scale-x-100" : "scale-x-0"}`} />
            </button>
          );
        })}
      </div>

      <div key={`${tab}-${venueId}-${onlyAvailable}`} id="games-panel" role="tabpanel" aria-labelledby={`games-tab-${tab}`} className="mt-7 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {list.map((g, i) => <SessionCard key={`${tab}-${g.id}`} s={g} tab={tab} now={now} i={i} venue={g.venue} onJoin={() => setJoining(g)} />)}
        {all !== null && list.length === 0 && <p className="col-span-full rounded-2xl border border-white/15 bg-white/[.04] p-6 text-center text-sm text-white/70">{filtering ? "No games match these filters." : tab === "live" ? "No games are live right now." : "No upcoming games yet. Check back soon."}</p>}
        {all === null && !loadErr && <p className="col-span-full text-sm text-white/60">Loading games…</p>}
        {loadErr && <p role="alert" className="col-span-full text-sm text-red-300">{loadErr}</p>}
      </div>

      {joining && <JoinGameModal venue={joining.venue} session={joining} live={joining.phase === "LIVE"} dayText={dayLabel(joining.dayOffset, now)} timeText={range(joining.start, joining.end)} onClose={closeJoin} />}
    </section>
  );
}
