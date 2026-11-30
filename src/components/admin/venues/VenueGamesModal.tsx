"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarDays, Clock, ImagePlus, Loader2, Pencil, Plus, Trash2, Trophy, Users, Wallet } from "lucide-react";
import ConfirmDialog from "@/components/admin/ui/ConfirmDialog";
import Field, { Toggle } from "@/components/admin/ui/Field";
import Modal from "@/components/admin/ui/Modal";
import { useToast } from "@/components/admin/ui/Toast";
import { fmtDate, inr, toDateStr } from "@/lib/format";
import { gamesApi, venuesApi } from "@/services/admin";
import type { AdminGame, AdminVenue, GameInput, GamePhase } from "@/types/admin";

const LEVELS = ["Beginner", "Intermediate", "Advanced", "All levels"];
type Errors = Partial<Record<"title" | "sport" | "date" | "time" | "entryFee" | "prize" | "totalSpots" | "image", string>>;

const blank = (sport: string): GameInput => ({
  sport, title: "", level: "All levels", description: "", image: "", phase: "UPCOMING", date: toDateStr(new Date()),
  startTime: "18:00", endTime: "19:00", totalSpots: 10, entryFee: 0, prize: 0, showPrize: true,
});
const fromGame = (g: AdminGame): GameInput => ({ sport: g.sport, title: g.title, level: g.level, description: g.description, image: g.image, phase: g.phase, date: g.date, startTime: g.startTime, endTime: g.endTime, totalSpots: g.total, entryFee: g.fee, prize: g.prize, showPrize: g.showPrize });

function validate(f: GameInput, booked: number): Errors {
  const e: Errors = {};
  if (f.title.trim().length < 3) e.title = "Enter a game title (min 3 characters)";
  if (!f.sport) e.sport = "Choose a sport";
  if (!f.date) e.date = "Pick the game date";
  if (!f.startTime || !f.endTime || f.endTime <= f.startTime) e.time = "End time must be after start time";
  if (!(f.entryFee >= 1)) e.entryFee = "Entry fee must be at least ₹1";
  if (f.prize < 0) e.prize = "Prize cannot be negative";
  if (!Number.isInteger(f.totalSpots) || f.totalSpots < 1 || f.totalSpots > 200) e.totalSpots = "Members must be between 1 and 200";
  else if (f.totalSpots < booked) e.totalSpots = `${booked} spots are already booked`;
  return e;
}

function GameForm({ venue, game, onCancel, onSaved }: { venue: AdminVenue; game: AdminGame | null; onCancel: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<GameInput>(() => (game ? fromGame(game) : blank(venue.sports[0] ?? "")));
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false), [uploading, setUploading] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const set = <K extends keyof GameInput>(k: K, v: GameInput[K]) => setF((p) => ({ ...p, [k]: v }));
  const levels = Array.from(new Set([...LEVELS, f.level]));
  const sports = Array.from(new Set([...venue.sports, f.sport].filter(Boolean)));

  const upload = async (files: FileList | null) => {
    const picked = files?.[0];
    if (!picked) return;
    if (!/^image\/(jpeg|png|webp)$/.test(picked.type) || picked.size > 4 * 1024 * 1024) return setErrors((p) => ({ ...p, image: "Use a JPG, PNG or WebP image under 4 MB" }));
    setUploading(true);
    const r = await venuesApi.uploadImage(picked);
    setUploading(false);
    if (r.error || !r.data) return setErrors((p) => ({ ...p, image: r.error ?? "Upload failed" }));
    setErrors((p) => ({ ...p, image: undefined })); set("image", r.data.url);
    if (file.current) file.current.value = "";
  };

  const save = async () => {
    const e = validate(f, game?.joined ?? 0); setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    const body: GameInput = { ...f, title: f.title.trim(), description: f.description.trim() };
    const r = game ? await gamesApi.update(game.id, body) : await gamesApi.create(venue.id, body);
    setBusy(false);
    if (r.error) return toast.error(r.error);
    toast.success(game ? "Game updated" : "Game added");
    onSaved();
  };

  return (
    <div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Game title" error={errors.title}><input className="adm-input" value={f.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Friday Night 5-a-side" /></Field></div>
        <Field label="Sport" error={errors.sport}><select className="adm-input" value={f.sport} onChange={(e) => set("sport", e.target.value)}>{sports.map((s) => <option key={s} value={s}>{s}</option>)}</select></Field>
        <Field label="Level"><select className="adm-input" value={f.level} onChange={(e) => set("level", e.target.value)}>{levels.map((l) => <option key={l} value={l}>{l}</option>)}</select></Field>

        <div className="sm:col-span-2">
          <p className="mb-1.5 text-xs font-bold text-white/80">Show this game under</p>
          <div role="radiogroup" aria-label="Game status" className="grid grid-cols-2 gap-2">
            {([["LIVE", "Live now", "Players can join right away"], ["UPCOMING", "Upcoming", "Players can reserve a spot"]] as [GamePhase, string, string][]).map(([v, label, note]) => (
              <button key={v} type="button" role="radio" aria-checked={f.phase === v} onClick={() => set("phase", v)} className={`rounded-xl border px-3 py-2.5 text-left transition ${f.phase === v ? "border-violet bg-violet/20" : "border-white/15 hover:bg-white/5"}`}>
                <span className="flex items-center gap-2 text-sm font-extrabold">{v === "LIVE" && <i className="h-2 w-2 rounded-full bg-red-500" aria-hidden="true" />}{label}</span>
                <span className="text-xs text-white/55">{note}</span>
              </button>))}
          </div>
        </div>

        <Field label="Date" error={errors.date}><input type="date" className="adm-input" value={f.date} onChange={(e) => set("date", e.target.value)} /></Field>
        <div>
          <p className="mb-1.5 text-xs font-bold text-white/80">Time</p>
          <div className="flex items-center gap-2"><input type="time" aria-label="Start time" className="adm-input" value={f.startTime} onChange={(e) => set("startTime", e.target.value)} /><span className="text-white/40">to</span><input type="time" aria-label="End time" className="adm-input" value={f.endTime} onChange={(e) => set("endTime", e.target.value)} /></div>
          {errors.time && <p role="alert" className="mt-1 text-xs text-red-300">{errors.time}</p>}
        </div>

        <Field label="Entry fee per player (₹)" error={errors.entryFee}><input type="number" min={0} step={50} className="adm-input" value={f.entryFee || ""} onChange={(e) => set("entryFee", Number(e.target.value))} /></Field>
        <Field label="Winning prize (₹)" error={errors.prize}><input type="number" min={0} step={100} className="adm-input" value={f.prize || ""} onChange={(e) => set("prize", Number(e.target.value))} placeholder="0 = no prize" /></Field>
        <Field label="Number of members (spots)" hint={game && game.joined > 0 ? `${game.joined} already booked` : undefined} error={errors.totalSpots}><input type="number" min={1} max={200} className="adm-input" value={f.totalSpots || ""} onChange={(e) => set("totalSpots", Number(e.target.value))} /></Field>
        <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[.03] px-3 py-2.5 sm:self-end">
          <div><p className="text-xs font-bold text-white/80">Show winning prize to players</p><p className="text-xs text-white/45">{f.showPrize ? "Shown on the venue page" : "Hidden from players"}</p></div>
          <Toggle checked={f.showPrize} onChange={(v) => set("showPrize", v)} label="Show winning prize to players" />
        </div>

        <div className="sm:col-span-2"><Field label="Short description (optional)"><textarea rows={2} maxLength={300} className="adm-input" value={f.description} onChange={(e) => set("description", e.target.value)} placeholder="Format, rules, what to bring…" /></Field></div>

        <div className="sm:col-span-2">
          <p className="mb-1.5 text-xs font-bold text-white/80">Game image <span className="font-normal text-white/45">· optional, the sport picture is used if empty</span></p>
          <div className="flex items-center gap-3">
            {f.image && (/* eslint-disable-next-line @next/next/no-img-element */ <img src={f.image} alt="Game banner" className="h-16 w-28 rounded-lg border border-white/10 object-cover" />)}
            <button type="button" className="adm-btn" onClick={() => file.current?.click()} disabled={uploading}>{uploading ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} aria-hidden="true" />}{f.image ? "Replace" : "Upload"}</button>
            {f.image && <button type="button" className="adm-btn text-red-300" onClick={() => set("image", "")}><Trash2 size={14} aria-hidden="true" />Remove</button>}
            <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => upload(e.target.files)} />
          </div>
          {errors.image && <p role="alert" className="mt-1 text-xs text-red-300">{errors.image}</p>}
        </div>
      </div>
      <div className="mt-6 flex flex-wrap justify-end gap-2 border-t border-white/10 pt-4">
        <button className="adm-btn" onClick={onCancel} disabled={busy}>Back</button>
        <button className="adm-btn-primary" onClick={save} disabled={busy || uploading}>{busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}{game ? "Save game" : "Add game"}</button>
      </div>
    </div>
  );
}

export default function VenueGamesModal({ venue, onClose }: { venue: AdminVenue | null; onClose: () => void }) {
  const toast = useToast();
  const [games, setGames] = useState<AdminGame[] | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<AdminGame | "new" | null>(null);
  const [removing, setRemoving] = useState<AdminGame | null>(null);

  const load = useCallback(async () => {
    if (!venue) return;
    const r = await gamesApi.list(venue.id);
    if (r.data) { setGames(r.data); setError(""); } else setError(r.error ?? "Could not load games");
  }, [venue]);
  useEffect(() => { setGames(null); setEditing(null); setError(""); if (venue) void load(); }, [venue, load]);

  const cancelGame = async () => {
    if (!removing) return;
    const r = await gamesApi.cancel(removing.id);
    if (r.error) { toast.error(r.error); return; }
    toast.success(removing.ended ? "Game deleted" : "Game removed"); setRemoving(null); void load();
  };

  if (!venue) return null;
  const noSports = venue.sports.length === 0;
  return (
    <>
      <Modal open onClose={onClose} size="lg" title={editing ? (editing === "new" ? `Add game · ${venue.name}` : `Edit game · ${venue.name}`) : `Games · ${venue.name}`}>
        {editing ? (
          <GameForm venue={venue} game={editing === "new" ? null : editing} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} />
        ) : (
          <div>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-white/60">Games appear on this venue&apos;s page under <b>Live now</b> or <b>Upcoming</b>. Players pay the entry fee with Razorpay to join.</p>
              <button className="adm-btn-primary" onClick={() => setEditing("new")} disabled={noSports}><Plus size={16} aria-hidden="true" />Add game</button>
            </div>
            {noSports && <p className="mb-3 text-sm text-amber-300">Add at least one sport to this venue before creating games.</p>}
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            {games === null && !error && <p className="flex items-center gap-2 text-sm text-white/60"><Loader2 size={14} className="animate-spin" />Loading games…</p>}
            {games?.length === 0 && <p className="rounded-xl border border-white/10 bg-white/[.03] p-6 text-center text-sm text-white/60">No games yet. Add the first one.</p>}
            <ul className="space-y-3">
              {games?.map((g) => (
                <li key={g.id} className="flex flex-wrap items-start gap-4 rounded-xl border border-white/10 bg-white/[.03] p-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {g.image ? <img src={g.image} alt="" className="h-20 w-32 shrink-0 rounded-lg object-cover" /> : <div className="grid h-20 w-32 shrink-0 place-items-center rounded-lg bg-white/5 text-xs text-white/40">Sport picture</div>}
                  <div className="min-w-[200px] flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <b className="text-[15px]">{g.title}</b>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${g.phase === "LIVE" ? "bg-red-500 text-white" : "bg-white/15"}`}>{g.phase === "LIVE" ? "Live now" : "Upcoming"}</span>
                      {g.ended && <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase text-white/60">Ended</span>}
                    </div>
                    <p className="mt-0.5 text-xs text-white/60">{g.sport} · {g.level}</p>
                    <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/75">
                      <span className="inline-flex items-center gap-1"><CalendarDays size={12} aria-hidden="true" />{fmtDate(g.date)}</span>
                      <span className="inline-flex items-center gap-1"><Clock size={12} aria-hidden="true" />{g.startTime} – {g.endTime}</span>
                      <span className="inline-flex items-center gap-1"><Users size={12} aria-hidden="true" />{g.joined} / {g.total}</span>
                      <span className="inline-flex items-center gap-1"><Wallet size={12} aria-hidden="true" />{inr(g.fee)}</span>
                      <span className="inline-flex items-center gap-1"><Trophy size={12} aria-hidden="true" />{inr(g.prize)}{!g.showPrize && <span className="text-white/45"> · hidden</span>}</span>
                    </p>
                  </div>
                  <div className="flex gap-1">
                    <button className="adm-icon-btn" title="Edit game" aria-label={`Edit ${g.title}`} onClick={() => setEditing(g)}><Pencil size={16} /></button>
                    <button className="adm-icon-btn hover:!text-red-300" title={g.ended ? "Delete game" : "Remove game"} aria-label={`${g.ended ? "Delete" : "Remove"} ${g.title}`} onClick={() => setRemoving(g)}><Trash2 size={16} /></button>
                  </div>
                </li>))}
            </ul>
          </div>
        )}
      </Modal>
      <ConfirmDialog open={!!removing} title={removing?.ended ? "Delete ended game" : "Remove game"} message={removing?.ended ? `Delete “${removing.title}”? This game has ended, so it can be deleted whatever the payment status of its players. Their bookings and payments are kept in the records.` : `Remove “${removing?.title ?? ""}” from the venue page? Games that players have already joined cannot be removed until those bookings are cancelled and refunded.`} confirmLabel={removing?.ended ? "Delete game" : "Remove game"} danger onConfirm={cancelGame} onClose={() => setRemoving(null)} />
    </>
  );
}
