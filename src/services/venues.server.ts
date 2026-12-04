// Server-only data access for server components: reads Postgres directly instead of making an HTTP call to our own API
// (faster, and it keeps working when the deployment is protected). Never import this from a "use client" file.
import { cache } from "react";
import { ApiError } from "@/server/http";
import { searchVenues, venueDetail } from "@/server/venues";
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

export const getVenueServer = cache((id: string) =>
  /^\d{1,15}$/.test(id)
    ? wrap<VenueDetail>(() => venueDetail(Number(id)), "Could not load venue")
    : Promise.resolve<ApiResponse<VenueDetail>>({ data: null, error: "Venue not found", code: "NOT_FOUND", status: 404 }));
