"use client";
import { useEffect, useState } from "react";
import { ErrorState, Skeleton } from "@/components/admin/ui/States";
import Field, { Toggle } from "@/components/admin/ui/Field";
import { useToast } from "@/components/admin/ui/Toast";
import { useAsync } from "@/hooks/useAdminData";
import { hostingAdminApi } from "@/services/admin/hosting";

export default function SettingsTab() {
  const toast = useToast();
  const { data, loading, error, reload } = useAsync(() => hostingAdminApi.settings());
  const [f, setF] = useState({ enabled: true, minAdvanceHours: "4", paymentWindowHours: "6", maxAdvanceDays: "30", notifyEmail: "" });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data) setF({ enabled: data.enabled, minAdvanceHours: String(data.minAdvanceHours), paymentWindowHours: String(data.paymentWindowHours), maxAdvanceDays: String(data.maxAdvanceDays), notifyEmail: data.notifyEmail }); }, [data]);

  if (error) return <div className="adm-card"><ErrorState message={error} onRetry={reload} /></div>;
  if (loading && !data) return <Skeleton className="h-96" />;

  const num = (k: "minAdvanceHours" | "paymentWindowHours" | "maxAdvanceDays", label: string, hint: string) => (
    <Field label={label} hint={hint}><input type="number" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className="adm-input" /></Field>
  );
  const save = async () => {
    setBusy(true);
    const r = await hostingAdminApi.saveSettings({ enabled: f.enabled, minAdvanceHours: Number(f.minAdvanceHours), paymentWindowHours: Number(f.paymentWindowHours), maxAdvanceDays: Number(f.maxAdvanceDays), notifyEmail: f.notifyEmail.trim() });
    setBusy(false);
    if (r.error) return toast.error(r.fieldErrors ? Object.values(r.fieldErrors)[0] : r.error);
    toast.success("Hosting settings saved");
    reload();
  };

  return (
    <div className="adm-card max-w-2xl space-y-5 p-6">
      <Toggle checked={f.enabled} onChange={(v) => setF({ ...f, enabled: v })} label="Hosting is open to users" />
      <div className="grid gap-5 sm:grid-cols-2">
        {num("minAdvanceHours", "Minimum notice (hours)", "A game must be created at least this long before it starts. Default 4.")}
        {num("paymentWindowHours", "Payment window (hours)", "How long a host has to pay after approval (never later than 30 min before the game).")}
        {num("maxAdvanceDays", "Book up to (days ahead)", "How far in advance a game can be created.")}
      </div>
      <Field label="Notification e-mail" hint="New hosting requests are e-mailed here. Leave empty to use the support e-mail from Settings."><input type="email" value={f.notifyEmail} onChange={(e) => setF({ ...f, notifyEmail: e.target.value })} placeholder="team@playnora.co.in" className="adm-input" /></Field>
      <button className="adm-btn-primary" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save settings"}</button>
    </div>
  );
}
