"use client";
import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, ChevronDown, Info } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { allowedPlayerCounts, buildBlock, HOSTING_LEVELS, perPersonPrice } from "@/lib/hosting";
import { hostingService } from "@/services/hosting";
import type { HostedGame, HostingOptions } from "@/types/hosting";
import { Err, field, option, PHONE_RE, PhoneInput, PlayerNames, resize, ring, rupees, Sheet, shortVenue, tenDigits } from "./ui";
import SlotPicker, { type SlotState } from "./SlotPicker";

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
  const [slotIds, setSlotIds] = useState<number[]>([]);
  const [full, setFull] = useState<number[]>([]);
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
  const chosen = sport ? slotIds.map((i) => sport.slots.find((s) => s.id === i)).filter((s): s is NonNullable<typeof s> => !!s) : [];
  // Several slots chosen back-to-back make one game: first start and total length.
  const block = chosen.length ? buildBlock(chosen.map((s) => ({ id: s.id, start: s.start, durationMinutes: s.durationMinutes }))).block : null;
  // Price per person = the sport's target price (scaled to the game length) / players in the game. The server recomputes it.
  const counts = sport ? allowedPlayerCounts(sport.minPlayers, sport.maxPlayers, sport.disabledCounts) : [];
  const minutes = block?.durationMinutes ?? 60;
  const pricePer = sport && capacity ? perPersonPrice(sport.targetPrice, minutes, capacity) : 0;
  const today = istToday();
  const seats = players.length;
  const total = pricePer && block ? pricePer * seats : 0;

  // Which slots are already fully taken on the chosen date (the server re-checks on submit).
  useEffect(() => {
    setFull([]);
    if (!venueId || !sportId || !date) return;
    let alive = true;
    hostingService.availability(venueId, sportId, date).then((r) => { if (alive && r.data) setFull(r.data.fullSlotIds); });
    return () => { alive = false; };
  }, [venueId, sportId, date]);

  // A slot can be picked only if it starts at least `minAdvanceHours` from now and is not fully booked.
  const slotState = useMemo(() => {
    const m = new Map<number, SlotState>();
    if (!sport || !date || !opts) return m;
    const earliest = Date.now() + opts.minAdvanceHours * 3_600_000;
    for (const s of sport.slots) m.set(s.id, new Date(`${date}T${s.start}:00+05:30`).getTime() < earliest ? "soon" : full.includes(s.id) ? "full" : "ok");
    return m;
  }, [sport, date, opts, full]);
  const slotsOk = !!block && slotIds.every((i) => slotState.get(i) === "ok");

  const pickVenue = (id: number) => {
    setVenueId(id); setSlotIds([]);
    const v = opts?.venues.find((x) => x.id === id);
    pickSport(v && v.sports.length === 1 ? v.sports[0].id : 0, v);
  };
  const pickSport = (id: number, v = venue) => {
    setSportId(id); setSlotIds([]);
    const s = v?.sports.find((x) => x.id === id);
    const ok = s ? allowedPlayerCounts(s.minPlayers, s.maxPlayers, s.disabledCounts) : [];
    setCapacity(ok.length ? ok.reduce((best, n) => (Math.abs(n - 10) < Math.abs(best - 10) ? n : best), ok[0]) : 0);
  };
  const setParty = (n: number) => setPlayers((p) => resize(p, n));

  const errs: Record<string, string> = {};
  if (!venueId) errs.venueId = "Choose a venue";
  if (!sportId) errs.sportId = "Choose a sport";
  if (!date) errs.date = "Choose a date";
  if (!slotsOk) errs.slotIds = date ? (slotIds.length ? "Choose available, back-to-back time slots" : "Choose at least one time slot") : "Pick a date first";
  if (sport && !counts.includes(capacity)) errs.totalSpots = `Choose ${sport.minPlayers} to ${sport.maxPlayers} players`;
  if (players.some((p) => p.trim().length < 2)) errs.players = seats === 1 ? "Enter your name" : "Enter a name for every player";
  if (seats > capacity && capacity > 0) errs.players = "Your group can’t be bigger than the game";
  if (title.trim().length < 3) errs.title = "Give your game a name (3+ characters)";
  if (!PHONE_RE.test(phone)) errs.hostPhone = "Enter a valid 10-digit mobile number";
  const e = (k: string) => (tried ? errs[k] ?? serverErrs[k] : serverErrs[k]);

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setTried(true); setErr(""); setServerErrs({});
    if (Object.keys(errs).length) return;
    if (block && opts && new Date(`${date}T${block.start}:00+05:30`).getTime() < Date.now() + opts.minAdvanceHours * 3_600_000) {
      setServerErrs({ slotIds: `A game must be created at least ${opts.minAdvanceHours} hours before it starts. Please pick a later slot.` });
      setSlotIds([]); // the list is recalculated against the current time
      return;
    }
    setBusy(true);
    const r = await hostingService.create({ venueId, sportId, slotIds, date, totalSpots: capacity, players: players.map((p) => p.trim()), title: title.trim(), level, description: about.trim(), hostPhone: `+91${phone}` });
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
            {sport && <span className="mt-1.5 block text-xs font-normal text-white/55">{sport.minPlayers} to {sport.maxPlayers} players per game</span>}
            <Err id="ch-s" msg={e("sportId")} />
          </label>

          <label className="block text-sm font-bold">Date
            <input type="date" value={date} min={today} max={addDays(today, opts.maxAdvanceDays)} onChange={(ev) => { setDate(ev.target.value); setSlotIds([]); }} aria-invalid={!!e("date")} className={`${field} ${ring(!!e("date"))} mt-1.5 font-normal`} />
            <Err id="ch-d" msg={e("date")} />
          </label>

          <div>
            <label htmlFor="ch-slots" className="text-sm font-bold">Time slot(s)</label>
            {!sport || !date ? <p className="mt-1.5 text-xs text-white/55">Choose a sport and date to see the available slots.</p> : (
              <SlotPicker id="ch-slots" slots={sport.slots} states={slotState} value={slotIds} onChange={setSlotIds} bad={!!e("slotIds")} />
            )}
            <span className="mt-1.5 flex items-start gap-1.5 text-xs font-normal text-white/55"><Info size={13} className="mt-0.5 shrink-0" aria-hidden="true" />Slots that start in less than {opts.minAdvanceHours} hours can’t be booked, so only later slots can be chosen. Pick several back-to-back slots for a longer game.</span>
            <Err id="ch-t" msg={e("slotIds")} />
          </div>

          {sport && (
            <>
              <div className="text-sm font-bold" role="group" aria-labelledby="ch-n-label"><span id="ch-n-label">Players in the game</span>
                <ul className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="Number of players and price per person">
                  {counts.map((n) => {
                    const on = n === capacity;
                    return (
                      <li key={n}>
                        <button type="button" aria-pressed={on} onClick={() => { setCapacity(n); setPlayers((p) => (p.length > n ? resize(p, n) : p)); }}
                          className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${on ? "border-brand bg-brand/15" : "border-white/20 bg-white/[.04] hover:bg-white/10"}`}>
                          <span className="block text-sm font-extrabold">{n} players</span>
                          <span className="block text-xs font-normal text-white/70">{rupees(perPersonPrice(sport.targetPrice, minutes, n))} / person</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <span className="mt-1.5 block text-xs font-normal text-white/55">Pick the size of your game ({sport.minPlayers} to {sport.maxPlayers} players). The price per person is the game’s total split between everyone, so fewer players means a higher price each. Others can join the remaining spots.</span>
                <Err id="ch-n" msg={e("totalSpots")} />
              </div>
              <div className="text-sm font-bold">Players you’re bringing
                <Select aria-label="Players you are bringing" value={seats} onChange={(ev) => setParty(Number(ev.target.value))}>
                  {Array.from({ length: Math.max(1, capacity) }, (_, i) => i + 1).map((n) => <option key={n} value={n} className={option}>{n} {n === 1 ? "player (just me)" : "players"}</option>)}
                </Select>
                <span className="block text-xs font-normal text-white/55">You pay for everyone in your group, including you. Add a name for each.</span>
                <PlayerNames names={players} onChange={setPlayers} bad={tried && !!errs.players} errId="ch-p" />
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
            <div className="flex justify-between"><span className="text-white/70">{block && pricePer ? `${rupees(pricePer)} × ${seats} ${seats === 1 ? "person" : "people"}${chosen.length > 1 ? ` (${chosen.length} slots)` : ""}` : "Price per person"}</span><span>{block && pricePer ? rupees(total) : "—"}</span></div>
            <div className="mt-3 flex justify-between border-t border-white/15 pt-3 text-base font-extrabold"><span>Total to pay after approval</span><span>{block && pricePer ? rupees(total) : "—"}</span></div>
            <p className="mt-2 text-xs text-white/55">Per-person price set by PlayNora. Nothing is charged now: we review your request first, then email you a payment link.</p>
          </div>
        </form>
      )}
    </Sheet>
  );
}
