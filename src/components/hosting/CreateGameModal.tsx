"use client";
import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, ChevronDown, Info } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { closeMinutes, endTimes, gameMinutes, gamePricePerPerson, HOSTING_LEVELS, label12, startTimes, toMinutes } from "@/lib/hosting";
import { hostingService } from "@/services/hosting";
import type { HostedGame, HostingBusyWindow, HostingOptions } from "@/types/hosting";
import { Err, field, option, PHONE_RE, PhoneInput, PlayerNames, resize, ring, rupees, Sheet, shortVenue, tenDigits } from "./ui";

const istToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); // YYYY-MM-DD
const addDays = (ymd: string, n: number) => { const d = new Date(`${ymd}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

const Select = ({ children, bad, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement> & { bad?: boolean }) => (
  <span className="relative mt-1.5 block">
    <select {...rest} className={`${field} ${ring(!!bad)} appearance-none pr-10 font-normal`}>{children}</select>
    <ChevronDown size={18} aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-white/60" />
  </span>
);

export default function CreateGameModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const { user } = useAuth();
  const [opts, setOpts] = useState<HostingOptions | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [venueId, setVenueId] = useState(0);
  const [sportId, setSportId] = useState(0);
  const [date, setDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [busy_, setBusyWindows] = useState<HostingBusyWindow[]>([]);
  const [capacity, setCapacity] = useState(0);
  const [players, setPlayers] = useState<string[]>([user?.fullName ?? ""]);
  const [title, setTitle] = useState("");
  const [level, setLevel] = useState<string>(HOSTING_LEVELS[0]);
  const [about, setAbout] = useState("");
  const [phone, setPhone] = useState(tenDigits(user?.phone));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [serverErrs, setServerErrs] = useState<Record<string, string>>({});
  const [done, setDone] = useState<HostedGame | null>(null);

  useEffect(() => {
    let alive = true;
    hostingService.options().then((r) => { if (!alive) return; if (r.data) setOpts(r.data); else setLoadErr(r.error ?? "Could not load hosting options. Please try again."); });
    return () => { alive = false; };
  }, []);

  const venue = opts?.venues.find((v) => v.id === venueId);
  const sport = venue?.sports.find((s) => s.id === sportId);
  const tier = sport?.tiers.find((t) => t.players === capacity);
  const today = istToday();
  const seats = players.length;
  // Price per person = the admin's one-hour price for this number of players x hours.
  const minutes = startTime && endTime ? gameMinutes(startTime, endTime) : 0;
  const perPerson = tier && minutes > 0 ? gamePricePerPerson(tier.pricePerPerson, minutes) : 0;
  const total = tier && minutes > 0 ? Math.round(perPerson * 100 * seats) / 100 : 0;
  // Only times inside the window the admin set for this sport; end times start after the chosen start time.
  const times = useMemo(() => (sport ? startTimes(sport.openTime, sport.closeTime) : []), [sport]);
  const ends = useMemo(() => (sport && startTime ? endTimes(sport.closeTime, startTime) : []), [sport, startTime]);

  // Times when every court is already taken on the chosen date (the server re-checks on submit).
  useEffect(() => {
    setBusyWindows([]);
    if (!venueId || !sportId || !date) return;
    let alive = true;
    hostingService.availability(venueId, sportId, date).then((r) => { if (alive && r.data) setBusyWindows(r.data.busy); });
    return () => { alive = false; };
  }, [venueId, sportId, date]);

  // A start time can be picked only if it is at least `minAdvanceHours` from now and the whole game avoids busy windows.
  const timeState = (t: string): "ok" | "soon" | "full" => {
    if (!date || !opts) return "ok";
    if (new Date(`${date}T${t}:00+05:30`).getTime() < Date.now() + opts.minAdvanceHours * 3_600_000) return "soon";
    const m = toMinutes(t);
    return busy_.some((w) => m >= toMinutes(w.start) && m < closeMinutes(w.end)) ? "full" : "ok";
  };
  // An end time is blocked when the game from the chosen start to it would overlap a fully booked window.
  const endState = (t: string): "ok" | "full" => {
    const s0 = toMinutes(startTime), e0 = closeMinutes(t);
    return busy_.some((w) => s0 < closeMinutes(w.end) && e0 > toMinutes(w.start)) ? "full" : "ok";
  };
  const timeOk = !!startTime && times.includes(startTime) && timeState(startTime) === "ok";
  const endOk = !!endTime && ends.includes(endTime) && endState(endTime) === "ok";

  const pickVenue = (id: number) => {
    setVenueId(id); setStartTime(""); setEndTime("");
    const v = opts?.venues.find((x) => x.id === id);
    pickSport(v && v.sports.length === 1 ? v.sports[0].id : 0, v);
  };
  const pickSport = (id: number, v = venue) => {
    setSportId(id); setStartTime(""); setEndTime("");
    const s = v?.sports.find((x) => x.id === id);
    // Start on the tier closest to 10 players (or the first one).
    let best = 0;
    for (const t of s?.tiers ?? []) if (!best || Math.abs(t.players - 10) < Math.abs(best - 10)) best = t.players;
    setCapacity(best);
  };
  const setParty = (n: number) => setPlayers((p) => resize(p, n));

  const errs: Record<string, string> = {};
  if (!venueId) errs.venueId = "Choose a venue";
  if (!sportId) errs.sportId = "Choose a sport";
  if (!date) errs.date = "Choose a date";
  if (!timeOk) errs.startTime = !date ? "Pick a date first" : startTime ? "Choose a start time that is free and far enough ahead" : "Choose a start time";
  if (!endOk) errs.endTime = !startTime ? "Choose a start time first" : endTime ? "Choose an end time that is free" : "Choose an end time";
  if (sport && !tier) errs.totalSpots = "Choose the number of players";
  // Only your own name is required. The people you bring can stay unnamed, but a name you do type must be at least 2 characters.
  if (players[0].trim().length < 2) errs.players = "Enter your name";
  else if (players.some((p, i) => i > 0 && p.trim() !== "" && p.trim().length < 2)) errs.players = "A player’s name needs at least 2 characters, or leave it empty";
  if (seats > capacity && capacity > 0) errs.players = "Your group can’t be bigger than the game";
  if (title.trim().length < 3) errs.title = "Give your game a name (3+ characters)";
  if (!PHONE_RE.test(phone)) errs.hostPhone = "Enter a valid 10-digit mobile number";
  const e = (k: string) => (tried ? errs[k] ?? serverErrs[k] : serverErrs[k]);

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setTried(true); setErr(""); setServerErrs({});
    if (Object.keys(errs).length) return;
    if (opts && new Date(`${date}T${startTime}:00+05:30`).getTime() < Date.now() + opts.minAdvanceHours * 3_600_000) {
      setServerErrs({ startTime: `A game must be created at least ${opts.minAdvanceHours} hours before it starts. Please pick a later time.` });
      setStartTime(""); setEndTime("");
      return;
    }
    setBusy(true);
    const r = await hostingService.create({ venueId, sportId, date, startTime, endTime, totalSpots: capacity, players: players.map((p) => p.trim()), title: title.trim(), level, description: about.trim(), hostPhone: `+91${phone}` });
    setBusy(false);
    if (r.data) { setDone(r.data); onCreated(); return; }
    if (r.fieldErrors) setServerErrs(r.fieldErrors);
    setErr(r.error ?? "Could not send your request. Please try again.");
  };

  if (done) {
    return (
      <Sheet id="create-hosted-title" title="Request sent" onClose={onClose} footer={<button type="button" onClick={onClose} className="btn w-full">Done</button>}>
        <div className="space-y-4 px-5 py-8 text-center">
          <CheckCircle2 size={56} className="mx-auto text-green-400" aria-hidden="true" />
          <h3 className="text-xl font-extrabold">We’ve got your request!</h3>
          <p className="text-sm leading-relaxed text-white/75">Our team will review <b>{done.title}</b>. Once it’s approved we’ll email you{user ? <> at <b>{user.email}</b></> : null} a secure payment link for <b>{rupees(done.amount ?? 0)}</b>. After you pay, your game goes live for other players to join.</p>
          <p className="rounded-xl bg-white/[.05] p-3 text-sm">Reference <b className="tracking-wider">{done.reference}</b></p>
          <p className="text-xs text-white/55">You won’t be charged until your request is approved. Track it under “Your hosted games”.</p>
        </div>
      </Sheet>
    );
  }

  const blocked = loadErr || (opts && (!opts.enabled || opts.venues.length === 0));
  return (
    <Sheet id="create-hosted-title" title="Create a game" onClose={onClose} footer={blocked ? undefined : <>
      {err && <p role="alert" className="mb-3 text-sm text-red-300">{err}</p>}
      <button type="submit" form="create-hosted-form" disabled={busy || !opts} className="btn w-full">{busy ? "Sending…" : total ? `Send request · ${rupees(total)}` : "Send request"}</button>
    </>}>
      {!opts && !loadErr && <p className="px-5 py-10 text-center text-sm text-white/70">Loading…</p>}
      {loadErr && <p role="alert" className="px-5 py-10 text-center text-sm text-red-300">{loadErr}</p>}
      {opts && !opts.enabled && <p className="px-5 py-10 text-center text-sm text-white/75">Hosting is paused right now. Please check back soon.</p>}
      {opts && opts.enabled && opts.venues.length === 0 && <p className="px-5 py-10 text-center text-sm text-white/75">No games can be hosted yet. Please check back soon.</p>}
      {opts && opts.enabled && opts.venues.length > 0 && (
        <form id="create-hosted-form" onSubmit={submit} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 [-webkit-overflow-scrolling:touch]">
          <label className="block text-sm font-bold">Venue
            <Select value={venueId} onChange={(ev) => pickVenue(Number(ev.target.value))} bad={!!e("venueId")}>
              <option value={0} className={option}>Select a venue</option>
              {opts.venues.map((v) => <option key={v.id} value={v.id} className={option}>{shortVenue(v.name)}</option>)}
            </Select>
            {venue && <span className="mt-1.5 block text-xs font-normal text-white/55">{venue.location}</span>}
            <Err id="ch-v" msg={e("venueId")} />
          </label>

          <label className="block text-sm font-bold">Sport
            <Select value={sportId} onChange={(ev) => pickSport(Number(ev.target.value))} disabled={!venue} bad={!!e("sportId")}>
              <option value={0} className={option}>{venue ? "Select a sport" : "Choose a venue first"}</option>
              {venue?.sports.map((s) => <option key={s.id} value={s.id} className={option}>{s.name}</option>)}
            </Select>
            {sport && <span className="mt-1.5 block text-xs font-normal text-white/55">{sport.tiers[0].players} to {sport.tiers[sport.tiers.length - 1].players} players per game</span>}
            <Err id="ch-s" msg={e("sportId")} />
          </label>

          <label className="block text-sm font-bold">Date
            <input type="date" value={date} min={today} max={addDays(today, opts.maxAdvanceDays)} onChange={(ev) => { setDate(ev.target.value); setStartTime(""); setEndTime(""); }} aria-invalid={!!e("date")} className={`${field} ${ring(!!e("date"))} mt-1.5 font-normal`} />
            <Err id="ch-d" msg={e("date")} />
          </label>

          <div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm font-bold">Start time
                <Select id="ch-start" value={startTime} onChange={(ev) => { const t = ev.target.value; setStartTime(t); if (!sport || !endTimes(sport.closeTime, t).includes(endTime)) setEndTime(""); }} disabled={!sport || !date} bad={!!e("startTime")}>
                  <option value="" className={option}>{!sport || !date ? "Pick sport & date" : "Select time"}</option>
                  {times.map((t) => { const st = timeState(t); return <option key={t} value={t} disabled={st !== "ok"} className={option}>{label12(t)}{st === "soon" ? " · too soon" : st === "full" ? " · booked" : ""}</option>; })}
                </Select>
              </label>
              <label className="block text-sm font-bold">End time
                <Select id="ch-end" value={endTime} onChange={(ev) => setEndTime(ev.target.value)} disabled={!startTime} bad={!!e("endTime")}>
                  <option value="" className={option}>{startTime ? "Select time" : "Pick start first"}</option>
                  {ends.map((t) => <option key={t} value={t} disabled={endState(t) !== "ok"} className={option}>{label12(t)}{endState(t) !== "ok" ? " · booked" : ""}</option>)}
                </Select>
              </label>
            </div>
            {sport && <span className="mt-1.5 block text-xs font-normal text-white/55">Games for {sport.name} here run {label12(sport.openTime)} – {label12(sport.closeTime)}.{startTime && endTime ? ` Your game: ${label12(startTime)} – ${label12(endTime)}.` : ""}</span>}
            <span className="mt-1.5 flex items-start gap-1.5 text-xs font-normal text-white/55"><Info size={13} className="mt-0.5 shrink-0" aria-hidden="true" />Games must be created at least {opts.minAdvanceHours} hours before they start, so earlier times can’t be chosen.</span>
            <Err id="ch-t" msg={e("startTime") ?? e("endTime")} />
          </div>

          {sport && (
            <>
              <div className="text-sm font-bold">Players in the game
                <Select aria-label="Players in the game" value={capacity} onChange={(ev) => { const n = Number(ev.target.value); setCapacity(n); setPlayers((p) => (p.length > n ? resize(p, n) : p)); }}>
                  {sport.tiers.map((t) => <option key={t.players} value={t.players} className={option}>{t.players} players · {rupees(t.pricePerPerson)}/player</option>)}
                </Select>
                <span className="block text-xs font-normal text-white/55">The more players, the cheaper it is per person. Others can join the remaining spots.</span>
                <Err id="ch-n" msg={e("totalSpots")} />
              </div>
              <div className="text-sm font-bold">Players you’re bringing
                <Select aria-label="Players you are bringing" value={seats} onChange={(ev) => setParty(Number(ev.target.value))}>
                  {Array.from({ length: Math.max(1, capacity) }, (_, i) => i + 1).map((n) => <option key={n} value={n} className={option}>{n} {n === 1 ? "player (just me)" : "players"}</option>)}
                </Select>
                <span className="block text-xs font-normal text-white/55">You pay for everyone in your group, including you. Only your own name is needed. Names of the others are optional.</span>
                <PlayerNames names={players} onChange={setPlayers} othersOptional bad={tried && !!errs.players} errId="ch-p" />
                <Err id="ch-p2" msg={e("players")} />
              </div>
            </>
          )}

          <label className="block text-sm font-bold">Game name
            <input value={title} maxLength={80} onChange={(ev) => setTitle(ev.target.value)} placeholder="e.g. Sunday 5-a-side" aria-invalid={!!e("title")} className={`${field} ${ring(!!e("title"))} mt-1.5 font-normal`} />
            <Err id="ch-ti" msg={e("title")} />
          </label>

          <label className="block text-sm font-bold">Level
            <Select value={level} onChange={(ev) => setLevel(ev.target.value)}>{HOSTING_LEVELS.map((l) => <option key={l} value={l} className={option}>{l}</option>)}</Select>
          </label>

          <label className="block text-sm font-bold">About the game <span className="font-normal text-white/50">(optional)</span>
            <textarea value={about} maxLength={500} rows={3} onChange={(ev) => setAbout(ev.target.value)} placeholder="Rules, what to bring, vibe…" className={`${field} ${ring(false)} mt-1.5 resize-none font-normal`} />
          </label>

          <label className="block text-sm font-bold">Your mobile number
            <PhoneInput value={phone} onChange={setPhone} bad={!!e("hostPhone")} errId="ch-hp" />
            <Err id="ch-hp" msg={e("hostPhone")} />
          </label>

          <div className="rounded-xl bg-white/[.05] p-3.5 text-sm">
            <div className="flex justify-between"><span className="text-white/70">{tier && minutes > 0 ? `${rupees(perPerson)} × ${seats} ${seats === 1 ? "person" : "people"}${minutes !== 60 ? ` (${rupees(tier.pricePerPerson)}/player/hour × ${minutes / 60} hours)` : ""}` : "Price per person"}</span><span>{tier && minutes > 0 ? rupees(total) : "—"}</span></div>
            <div className="mt-3 flex justify-between border-t border-white/15 pt-3 text-base font-extrabold"><span>Total to pay after approval</span><span>{tier && minutes > 0 ? rupees(total) : "—"}</span></div>
            <p className="mt-2 text-xs text-white/55">Price per person depends on the number of players in the game. Nothing is charged now: we review your request first, then email you a payment link.</p>
          </div>
        </form>
      )}
    </Sheet>
  );
}
