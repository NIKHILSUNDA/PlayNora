import { http } from "./http";
import type { AdminHostedGame, AdminHostedPage, HostingConfigRow, HostingSettings } from "@/types/hosting";

export const hostingAdminApi = {
  list: (q: { status?: string; search?: string; page: number; pageSize: number }) => http<AdminHostedPage>("/admin/hosting/games", { query: q }),
  approve: (id: string, note?: string) => http<{ game: AdminHostedGame; emailSent: boolean }>(`/admin/hosting/games/${id}/approve`, { method: "POST", body: { note } }),
  reject: (id: string, reason: string) => http<AdminHostedGame>(`/admin/hosting/games/${id}/reject`, { method: "POST", body: { reason } }),
  cancel: (id: string, reason: string) => http<AdminHostedGame>(`/admin/hosting/games/${id}/cancel`, { method: "POST", body: { reason } }),
  refund: (id: string) => http<{ refunded: number; failed: number }>(`/admin/hosting/games/${id}/refund`, { method: "POST" }),
  cancelJoin: (joinId: string, reason: string) => http<{ refunded: boolean }>(`/admin/hosting/joins/${joinId}/cancel`, { method: "POST", body: { reason } }),
  settings: () => http<HostingSettings>("/admin/hosting/settings"),
  saveSettings: (b: Partial<HostingSettings>) => http<HostingSettings>("/admin/hosting/settings", { method: "PATCH", body: b }),
  config: () => http<HostingConfigRow[]>("/admin/hosting/config"),
  saveSport: (b: { venueId: number; sportId: number; enabled: boolean; minPlayers: number; maxPlayers: number; courts: number; startTime: string; endTime: string }) => http<null>("/admin/hosting/config", { method: "PUT", body: b }),
  savePrice: (b: { venueId: number; sportId: number; players: number; previousPlayers?: number; pricePerPerson: number; active: boolean }) => http<null>("/admin/hosting/prices", { method: "PUT", body: b }),
  deletePrice: (venueId: number, sportId: number, players: number) => http<null>("/admin/hosting/prices", { method: "DELETE", query: { venueId, sportId, players } }),
  fillPrices: (b: { venueId: number; sportId: number; venueTotal: number }) => http<null>("/admin/hosting/prices/fill", { method: "POST", body: b }),
};
