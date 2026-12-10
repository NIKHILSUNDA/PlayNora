export type Sport = "Football" | "Box Cricket" | "Pickleball" | "Padel";
export interface Venue {
  id: string; name: string; location: string; pricePerHour: number; rating: number; reviews: number;
  sports: Sport[]; image: string;
  geo?: { lat: number; lng: number; mapUrl?: string; placeName?: string };
  /** Per-sport hourly prices. Present only when the venue prices its sports differently; then it covers every sport of the venue. */
  prices?: Partial<Record<Sport, number>>;
}
export interface SlotTemplate { id: number; label: string; startTime: string; endTime: string }
export interface VenueDetail extends Venue { images?: string[]; slots: SlotTemplate[]; description?: string; amenities?: string[] }
export interface SlotAvailability extends SlotTemplate { available: boolean }
export interface PageData<T> { items: T[]; page: number; size: number; totalItems: number; totalPages: number }

export interface User { id: string; email: string; fullName: string; phone: string | null; role: "USER" | "ADMIN" }
export interface AuthSession { accessToken: string; tokenType: string; expiresInSeconds: number; user: User }

export type BookingStatus = "PENDING_PAYMENT" | "CONFIRMED" | "CANCELLED" | "EXPIRED";
export interface Booking {
  id: string; reference: string; status: BookingStatus;
  venue: { id: string; name: string; location: string; image: string };
  sport: string | null;
  /** Set when the booking is a spot in a game session. */
  session: { id: number; title: string; level: string; fee: number } | null;
  players: string[] | null;
  contact: { name: string; phone: string } | null;
  date: string; slot: string; startTime: string; endTime: string;
  venueAmount: number; platformFee: number; total: number; currency: string;
  holdExpiresAt: string; createdAt: string; confirmedAt: string | null;
}
export interface PaymentOrder {
  paymentId: string; orderId: string; keyId: string; amount: number; currency: string;
  bookingId: string; bookingReference: string; testMode: boolean; customerName: string; customerEmail: string;
}
export interface ApiResponse<T> { data: T | null; error: string | null; code?: string; fieldErrors?: Record<string, string>; status?: number }
