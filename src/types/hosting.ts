export type HostedStatus = "PENDING_APPROVAL" | "AWAITING_PAYMENT" | "LIVE" | "REJECTED" | "CANCELLED" | "EXPIRED";

/** A hosted game as the public / the host sees it. Phone, host party and amount only come back for the host (and admin). */
export interface HostedGame {
  id: string; reference: string; status: HostedStatus; title: string; description: string; level: string; sport: string;
  venue: { id: string; name: string; location: string; image: string };
  /** YYYY-MM-DD (India) */ date: string;
  /** HH:MM, 24h */ startTime: string;
  /** "6:00 PM" */ start: string; end: string;
  durationMinutes: number;
  /** Fixed price for ONE person (set by PlayNora for the slot). */ pricePerPerson: number;
  /** Capacity of the game, including the host's party. */ totalSpots: number;
  /** Seats taken (host party + paid joins). */ joined: number;
  /** Seats still bookable right now (also excludes seats held by someone who is paying). */ spotsLeft: number;
  hostName: string;
  /** LIVE = in progress right now, UPCOMING = starts later. */ phase: "LIVE" | "UPCOMING";
  isHost: boolean;
  /** Seats the signed-in user has booked in this game (0 = none). */ mySeats: number;
  hostPhone?: string; hostSeats?: number; hostPlayers?: string[]; amount?: number;
  payBy?: string | null; adminNote?: string | null; createdAt?: string;
}

/** What one person pays per HOUR of play when the game has `players` players. */
export interface HostingTier { players: number; pricePerPerson: number }
/** openTime / closeTime (HH:MM, India time) = the window the admin allows for this sport; a game must start and end inside it. */
export interface HostingSportOption { id: number; name: string; minPlayers: number; maxPlayers: number; openTime: string; closeTime: string; tiers: HostingTier[] }
export interface HostingVenueOption { id: number; name: string; location: string; image: string; sports: HostingSportOption[] }
export interface HostingOptions {
  enabled: boolean; minAdvanceHours: number; maxAdvanceDays: number; maxSeatsPerJoin: number; venues: HostingVenueOption[];
}

export interface CreateHostedInput {
  venueId: number; sportId: number; date: string;
  /** HH:MM, inside the venue's opening hours. */ startTime: string;
  /** HH:MM, after the start time; 00:00 means midnight. */ endTime: string;
  /** Players in the game: must be one of the player counts the admin priced. */ totalSpots: number;
  /** Names of everyone the host brings, host first. Its length is the number of seats the host pays for. */ players: string[];
  title: string; level: string; description: string; hostPhone: string;
}
export interface JoinHostedInput { phone: string; names: string[]; coupon?: string }

/** Razorpay checkout data for a host payment (joinId absent) or a join payment. */
export interface HostedPaymentOrder {
  paymentId: string; orderId: string; keyId: string; amount: number; currency: string; gameId: string; joinId?: string; reference: string;
  testMode: boolean; customerName: string; customerEmail: string; description: string;
}

export interface MyJoin { joinId: string; seats: number; names: string[]; amount: number; cancellable: boolean; game: HostedGame }
export interface MyHosting { hosted: HostedGame[]; joined: MyJoin[] }

// ---- admin ----
export interface AdminJoin { id: string; phone: string; seats: number; names: string[]; amount: number; status: string; payment: string | null }
export interface AdminHostedGame extends HostedGame {
  hostEmail: string;
  payment: { status: string; providerPaymentId: string | null; amount: number } | null;
  joins: AdminJoin[];
  decidedAt: string | null;
}
export interface AdminHostedPage {
  items: AdminHostedGame[]; total: number; page: number; pageSize: number; counts: Record<string, number>;
}
/** Price per person (for one hour) when the game has `players` players. */
export interface HostingConfigPrice { players: number; pricePerPerson: number; active: boolean }
/** Busy windows on a date: every court of the venue + sport is already held by another hosted game between start and end (HH:MM). */
export interface HostingBusyWindow { start: string; end: string }
/** One venue + sport and what the admin allows for it. `configured` is false until the admin saves it once. */
export interface HostingConfigRow {
  venueId: number; venueName: string; sportId: number; sportName: string;
  configured: boolean; enabled: boolean; minPlayers: number; maxPlayers: number; courts: number; startTime: string; endTime: string; venueOpen: string; venueClose: string; prices: HostingConfigPrice[];
}
export interface HostingSettings {
  enabled: boolean; minAdvanceHours: number; paymentWindowHours: number; maxAdvanceDays: number; notifyEmail: string;
}
