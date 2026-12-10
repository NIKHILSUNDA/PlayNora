// Server-only data access for server components: reads Postgres directly instead of making an HTTP call to our own API
// (faster, and it keeps working when the deployment is protected). Never import this from a "use client" file.
import { cache } from "react";
import { ApiError } from "@/server/http";
import { searchVenues, venueDetail } from "@/server/venues";
import { sessionsAll, sessionsForVenue } from "@/server/sessions";
import type { GameSession, GameWithVenue } from "@/data/sessions";
import type { ApiResponse, PageData, Sport, Venue, VenueDetail } from "@/types";

async function wrap<T>(fn: () => Promise<unknown>, fallback: string): Promise<ApiResponse<T>> {
  try {
    return { data: (await fn()) as T, error: null, status: 200 };
  } catch (e) {
    if (e instanceof ApiError) return { data: null, error: e.message, code: e.code, status: e.status };
    console.error(fallback, e);
    return { data: null, error: fallback, status: 500 };
  }
}

export const listVenuesServer = (sports: Sport[] = []) =>
  wrap<PageData<Venue>>(() => searchVenues(sports, null, 0, 20), "Could not load venues");

/** Every live and upcoming game (same data as GET /api/v1/sessions), for server-rendering the Games page. */
export const listGamesServer = () => wrap<GameWithVenue[]>(() => sessionsAll(), "Could not load games");

/** Live and upcoming games of one venue (same data as GET /api/v1/venues/{id}/sessions), for server-rendering the venue page. */
export const listVenueGamesServer = (venueId: string) => wrap<GameSession[]>(() => sessionsForVenue(Number(venueId)), "Could not load games");

// Only the canonical numeric form (no leading zeros, no sign): /venues/01 and /venues/001 would otherwise serve the same
// venue under several URLs. They now 404 instead of becoming duplicate pages.
export const getVenueServer = cache((id: string) =>
  /^[1-9]\d{0,14}$/.test(id)
    ? wrap<VenueDetail>(() => venueDetail(Number(id)), "Could not load venue")
    : Promise.resolve<ApiResponse<VenueDetail>>({ data: null, error: "Venue not found", code: "NOT_FOUND", status: 404 }));
