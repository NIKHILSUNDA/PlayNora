import type { Sport } from "@/types";

/** A game plus the venue it is at, as returned by GET /sessions (the Games page). */
export type GameWithVenue = GameSession & { venue: { id: string; name: string; location: string } };

/** A game at a venue, as returned by GET /venues/{id}/sessions. */
export interface GameSession {
  id: number;
  sport: Sport;
  title: string;
  level: string;
  joined: number;
  total: number;
  fee: number;
  prize: number;
  /** false = the admin hid the winning prize; the page must not show it (the server also sends prize 0). */
  showPrize: boolean;
  /** 0 = today (live), 1 = tomorrow, ... computed by the server in India time. */
  dayOffset: number;
  start: string;
  end: string;
  /** Chosen by the admin: which tab the game appears under. */
  phase: "LIVE" | "UPCOMING";
  /** Uploaded game banner; empty = fall back to the sport's picture. */
  image: string;
  description: string;
  /** YYYY-MM-DD */
  date: string;
}

/** Only for the price preview in the join dialog; the booking the server creates carries the real fee (admin setting). */
export const PLATFORM_FEE = 50;
