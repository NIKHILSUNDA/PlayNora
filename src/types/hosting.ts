export type HostedStatus = "PENDING_APPROVAL" | "AWAITING_PAYMENT" | "LIVE" | "REJECTED" | "CANCELLED" | "EXPIRED";

/** A hosted game as the public / the host sees it. Phone, host party and amount only come back for the host (and admin). */
export interface HostedGame {
  id: string; reference: string; status: HostedStatus; title: string; description: string; level: string; sport: string;
  venue: { id: string; name: string; location: string; image: string };
  /** YYYY-MM-DD (India) */ date: string;
  /** HH:MM, 24h */ startTime: string;
  /** "6:00 PM" */ start: string; end: string;
  durationMinutes: number;
  /** Price for ONE person: the sport's target price divided by the players in the game. */ pricePerPerson: number;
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

export interface HostingSlot { id: number; start: string; end: string; durationMinutes: number }
/** targetPrice = total to collect for one hour; the price per person is targetPrice / players (see perPersonPrice). */
export interface HostingSportOption { id: number; name: string; minPlayers: number; maxPlayers: number; targetPrice: number; disabledCounts: number[]; slots: HostingSlot[] }
export interface HostingVenueOption { id: number; name: string; location: string; image: string; sports: HostingSportOption[] }
export interface HostingOptions {
  enabled: boolean; minAdvanceHours: number; maxAdvanceDays: number; maxSeatsPerJoin: number; venues: HostingVenueOption[];
}

export interface CreateHostedInput {
  venueId: number; sportId: number; /** One or more back-to-back slots = one game. */ slotIds: number[]; date: string;
  /** Capacity of the game (inside the admin's min..max). */ totalSpots: number;
  /** Names of everyone the host brings, host first. Its length is the number of seats the host pays for. */ players: string[];
  title: string; level: string; description: string; hostPhone: string;
}
export interface JoinHostedInput { phone: string; names: string[] }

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
export interface HostingConfigSlot { id: number; startTime: string; endTime: string; durationMinutes: number; active: boolean }
/** One venue + sport and what the admin allows for it. `configured` is false until the admin saves it once. */
export interface HostingConfigRow {
  venueId: number; venueName: string; sportId: number; sportName: string;
  configured: boolean; enabled: boolean; minPlayers: number; maxPlayers: number; courts: number;
  /** Total to collect for one hour (null = not set, so users cannot host this sport yet). */ targetPrice: number | null; disabledCounts: number[];
  slots: HostingConfigSlot[];
}
export interface HostingSettings {
  enabled: boolean; minAdvanceHours: number; paymentWindowHours: number; maxAdvanceDays: number; notifyEmail: string;
}
