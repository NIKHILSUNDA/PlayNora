"use client";
import { useCallback, useEffect, useState } from "react";
import { Ban, Check, RotateCcw, X } from "lucide-react";
import ConfirmDialog from "@/components/admin/ui/ConfirmDialog";
import { EmptyState, ErrorState, Skeleton } from "@/components/admin/ui/States";
import Pagination from "@/components/admin/ui/Pagination";
import { useToast } from "@/components/admin/ui/Toast";
import { StatusPill } from "@/components/hosting/ui";
import { durationLabel } from "@/lib/hosting";
import { hostingAdminApi } from "@/services/admin/hosting";
import type { AdminHostedGame, AdminHostedPage } from "@/types/hosting";
import { venueName } from "@/lib/venueName";

const TABS: [string, string][] = [["PENDING_APPROVAL", "Pending"], ["AWAITING_PAYMENT", "Awaiting payment"], ["LIVE", "Live"], ["REJECTED", "Rejected"], ["CANCELLED", "Cancelled"], ["EXPIRED", "Expired"], ["ALL", "All"]];
type Action = { kind: "approve" | "reject" | "cancel" | "refund" | "cancelJoin"; g: AdminHostedGame; joinId?: string };
const money = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const short = venueName;

export default function RequestsTab() {
  const toast = useToast();
  const [status, setStatus] = useState("PENDING_APPROVAL");
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [tick, setTick] = useState(0);
  const [res, setRes] = useState<AdminHostedPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState<Action | null>(null);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => { const t = setTimeout(() => { setTerm(search); setPage(1); }, 300); return () => clearTimeout(t); }, [search]);
  useEffect(() => {
    let live = true;
    setLoading(true);
    hostingAdminApi.list({ status, search: term || undefined, page, pageSize }).then((r) => { if (!live) return; setRes(r.data); setError(r.error ?? null); setLoading(false); });
    return () => { live = false; };
  }, [status, term, page, pageSize, tick]);

  const run = async (a: Action, reason: string) => {
    const id = a.g.id;
    if (a.kind === "approve") {
      const r = await hostingAdminApi.approve(id, reason || undefined);
      if (r.error) return toast.error(r.error);
      if (r.data && !r.data.emailSent) toast.error(`Approved, but the e-mail could not be sent. Send this link to the host manually: ${window.location.origin}/hosting/pay/${id}`);
      else toast.success("Approved. The host has been e-mailed a payment link.");
    } else if (a.kind === "reject") {
      const r = await hostingAdminApi.reject(id, reason);
      if (r.error) return toast.error(r.error);
      toast.success("Request rejected and the host notified.");
    } else if (a.kind === "cancel") {
      const r = await hostingAdminApi.cancel(id, reason);
      if (r.error) return toast.error(r.error);
      toast.success("Game cancelled and everyone notified.");
    } else if (a.kind === "cancelJoin") {
      const r = await hostingAdminApi.cancelJoin(a.joinId!, reason);
      if (r.error) return toast.error(r.error);
      toast.success(r.data?.refunded ? "Booking cancelled and refunded." : "Booking cancelled. The refund could not be completed automatically: use Refund on this game.");
    } else {
      const r = await hostingAdminApi.refund(id);
      if (r.error) return toast.error(r.error);
      toast.success(`Refunded ${r.data?.refunded ?? 0} payment(s)${r.data?.failed ? `, ${r.data.failed} failed: try again` : ""}.`);
    }
    setAction(null);
    reload();
  };

  const copy: Record<Action["kind"], { title: string; message: (g: AdminHostedGame) => string; label: string; danger?: boolean; reason?: { label: string; required?: boolean } }> = {
    approve: { title: "Approve request", message: (g) => `${g.hostName} will be e-mailed a Pay button for ${money(g.amount ?? 0)} (${g.hostSeats ?? 1} × ${money(g.pricePerPerson)}). The slot is held until they pay or the payment window ends.`, label: "Approve & send payment link", reason: { label: "Note for the host (optional)" } },
    reject: { title: "Reject request", message: (g) => `Reject “${g.title}”? The host is e-mailed your reason and is not charged.`, label: "Reject request", danger: true, reason: { label: "Reason (sent to the host)", required: true } },
    cancel: { title: "Cancel game", message: (g) => g.status === "LIVE" ? `Cancel the live game “${g.title}”? The host and ${g.joins.filter((j) => j.status === "CONFIRMED").length} booked player group(s) are e-mailed and refunded automatically.` : `Cancel “${g.title}”?`, label: "Cancel game", danger: true, reason: { label: "Reason (sent to everyone affected)", required: true } },
    cancelJoin: { title: "Cancel player booking", message: () => "Remove this booking from the game and refund the player through Razorpay? The player is e-mailed.", label: "Cancel & refund", danger: true, reason: { label: "Reason (sent to the player)", required: true } },
    refund: { title: "Refund payments", message: () => "Refund every payment on this game that is waiting for a refund (the host and any players) through Razorpay? This cannot be undone.", label: "Refund now", danger: true },
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by status">
        {TABS.map(([k, label]) => {
          const n = k === "ALL" ? Object.values(res?.counts ?? {}).reduce((a, b) => a + b, 0) : res?.counts[k] ?? 0;
          return <button key={k} type="button" aria-pressed={status === k} onClick={() => { setStatus(k); setPage(1); }} className={`rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${status === k ? "border-violet bg-violet/25 text-white" : "border-white/15 text-white/70 hover:border-white/40"}`}>{label}{res ? <span className="ml-1.5 text-white/50">{n}</span> : null}</button>;
        })}
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search title, ref, host, venue…" aria-label="Search hosting requests" className="adm-input ml-auto max-w-[280px]" />
      </div>

      <div className="mt-5 space-y-3">
        {error ? <div className="adm-card"><ErrorState message={error} onRetry={reload} /></div>
          : loading && !res ? [0, 1, 2].map((i) => <Skeleton key={i} className="h-40" />)
          : res && res.items.length === 0 ? <div className="adm-card"><EmptyState title="Nothing here" hint={status === "PENDING_APPROVAL" ? "No requests are waiting for approval." : "No games match this filter."} /></div>
          : res?.items.map((g) => (
            <article key={g.id} className="adm-card adm-fade p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><h3 className="text-lg font-extrabold">{g.title}</h3><p className="font-mono text-xs text-white/45">{g.reference} · requested {g.createdAt ? new Date(g.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : ""}</p></div>
                <StatusPill status={g.status} />
              </div>
              <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
                <div><dt className="text-xs text-white/45">Host</dt><dd className="font-semibold">{g.hostName}</dd><dd className="text-xs text-white/60">{g.hostPhone} · {g.hostEmail}</dd></div>
                <div><dt className="text-xs text-white/45">Venue · sport</dt><dd className="font-semibold">{short(g.venue.name)}</dd><dd className="text-xs text-white/60">{g.sport} · {g.level}</dd></div>
                <div><dt className="text-xs text-white/45">When (IST)</dt><dd className="font-semibold">{g.date}</dd><dd className="text-xs text-white/60">{g.start} – {g.end} ({durationLabel(g.durationMinutes)})</dd></div>
                <div><dt className="text-xs text-white/45">Host pays</dt><dd className="font-semibold">{money(g.amount ?? 0)}</dd><dd className="text-xs text-white/60">{g.hostSeats ?? 1} × {money(g.pricePerPerson)} per person</dd></div>
                <div><dt className="text-xs text-white/45">Seats</dt><dd className="font-semibold">{g.joined}/{g.totalSpots}</dd><dd className="text-xs text-white/60">Host group: {(g.hostPlayers ?? []).join(", ")}</dd></div>
                <div><dt className="text-xs text-white/45">Host payment</dt><dd className="font-semibold">{g.payment ? g.payment.status.replace("_", " ") : "—"}</dd>{g.payment?.providerPaymentId && <dd className="font-mono text-xs text-white/50">{g.payment.providerPaymentId}</dd>}</div>
              </dl>
              {g.description && <p className="mt-3 text-sm text-white/65">“{g.description}”</p>}
              {g.adminNote && <p className="mt-2 text-xs text-amber-300">Admin note: {g.adminNote}</p>}
              {g.status === "AWAITING_PAYMENT" && g.payBy && <p className="mt-2 text-xs text-amber-300">Host must pay before {new Date(g.payBy).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true })} IST</p>}
              {g.joins.length > 0 && (
                <details className="mt-3 text-sm" open={g.status === "LIVE"}>
                  <summary className="cursor-pointer text-white/70">{g.joins.filter((j) => j.status === "CONFIRMED").reduce((n, j) => n + j.seats, 0)} seats booked by players</summary>
                  <ul className="mt-2 space-y-2">
                    {g.joins.map((j) => (
                      <li key={j.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/[.04] px-3 py-2 text-xs">
                        <span><b>{j.names.join(", ")}</b> · {j.phone} · {money(j.amount)} · <span className={j.status === "CONFIRMED" ? "text-green-300" : "text-white/50"}>{j.status.toLowerCase()}</span>{j.payment ? ` · payment ${j.payment.toLowerCase().replace("_", " ")}` : ""}</span>
                        {j.status === "CONFIRMED" && <button className="adm-btn-danger !py-1.5 text-xs" onClick={() => setAction({ kind: "cancelJoin", g, joinId: j.id })}>Cancel & refund</button>}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                {g.status === "PENDING_APPROVAL" && <><button className="adm-btn-primary" onClick={() => setAction({ kind: "approve", g })}><Check size={15} aria-hidden="true" />Approve</button><button className="adm-btn-danger" onClick={() => setAction({ kind: "reject", g })}><X size={15} aria-hidden="true" />Reject</button></>}
                {(g.status === "AWAITING_PAYMENT" || g.status === "LIVE") && <button className="adm-btn-danger" onClick={() => setAction({ kind: "cancel", g })}><Ban size={15} aria-hidden="true" />Cancel game</button>}
                {(g.payment?.status === "REFUND_REQUIRED" || g.joins.some((j) => j.payment === "REFUND_REQUIRED")) && <button className="adm-btn-primary" onClick={() => setAction({ kind: "refund", g })}><RotateCcw size={15} aria-hidden="true" />Refund pending payments</button>}
              </div>
            </article>
          ))}
      </div>
      {res && res.total > 0 && <div className="mt-5"><Pagination page={page} pageSize={pageSize} total={res.total} onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1); }} /></div>}

      {action && <ConfirmDialog open title={copy[action.kind].title} message={copy[action.kind].message(action.g)} confirmLabel={copy[action.kind].label} danger={copy[action.kind].danger} reason={copy[action.kind].reason} onConfirm={(r) => run(action, r)} onClose={() => setAction(null)} />}
    </>
  );
}
