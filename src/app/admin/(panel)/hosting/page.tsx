"use client";
import { useState } from "react";
import PlanTab from "@/components/admin/hosting/PlanTab";
import RequestsTab from "@/components/admin/hosting/RequestsTab";
import SettingsTab from "@/components/admin/hosting/SettingsTab";
import PageHeader from "@/components/admin/ui/PageHeader";

const TABS = [["requests", "Requests"], ["plan", "Players, slots & prices"], ["settings", "Settings"]] as const;

export default function HostingAdminPage() {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("requests");
  return (
    <>
      <PageHeader title="Hosting" accent="control" description="Approve user-created games, set the fixed hosting prices and control the rules." />
      <div className="mb-6 flex gap-1 border-b border-white/10" role="tablist">
        {TABS.map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-bold transition ${tab === k ? "border-violet text-white" : "border-transparent text-white/60 hover:text-white"}`}>{label}</button>)}
      </div>
      {tab === "requests" ? <RequestsTab /> : tab === "plan" ? <PlanTab /> : <SettingsTab />}
    </>
  );
}
