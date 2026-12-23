import { apiRequest } from "@/services/api";
import type { CreateHostedInput, HostingBusyWindow, HostedGame, HostedPaymentOrder, HostingOptions, JoinHostedInput, MyHosting } from "@/types/hosting";

/** Hosting API calls. Every call goes through the shared client (session refresh, JSON envelope). */
export const hostingService = {
  options: () => apiRequest<HostingOptions>("/hosting/options", { auth: false }),
  availability: (venueId: number, sportId: number, date: string) => apiRequest<{ busy: HostingBusyWindow[] }>("/hosting/availability", { auth: false, query: { venueId, sportId, date } }),
  live: () => apiRequest<HostedGame[]>("/hosting/games"),
  mine: () => apiRequest<MyHosting>("/hosting/mine"),
  create: (b: CreateHostedInput) => apiRequest<HostedGame>("/hosting/games", { method: "POST", body: b }),
  get: (id: string) => apiRequest<HostedGame>(`/hosting/games/${encodeURIComponent(id)}`),
  /** Reserves the seats and returns the order to pay for them. */
  join: (id: string, b: JoinHostedInput) => apiRequest<HostedPaymentOrder>(`/hosting/games/${encodeURIComponent(id)}/join`, { method: "POST", body: b }),
  cancelJoin: (joinId: string) => apiRequest<{ refunded: boolean }>(`/hosting/joins/${encodeURIComponent(joinId)}/cancel`, { method: "POST" }),
  cancel: (id: string) => apiRequest<HostedGame>(`/hosting/games/${encodeURIComponent(id)}/cancel`, { method: "POST" }),
  createOrder: (id: string, coupon = "") => apiRequest<HostedPaymentOrder>(`/hosting/games/${encodeURIComponent(id)}/pay`, { method: "POST", body: { coupon } }),
  verify: (b: { razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string }) => apiRequest<HostedGame>("/hosting/verify", { method: "POST", body: b }),
};
