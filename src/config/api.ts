/** Backend routes used by the admin dashboard (all under /api/v1, see services/api.ts for the base URL). */
export const ENDPOINTS = {
  changePassword: "/auth/change-password",
  stats: "/admin/stats",
  reports: "/admin/reports",
  users: "/admin/users",
  venues: "/admin/venues",
  venueImages: "/admin/venues/images",
  bookings: "/admin/bookings",
  transactions: "/admin/transactions",
  transactionSummary: "/admin/transactions/summary",
  profile: "/admin/profile",
  settings: "/admin/settings",
  sports: "/sports",
  sessions: "/admin/sessions",
} as const;
