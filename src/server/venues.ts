import { rows, one } from "./db";
import { ApiError } from "./http";
import { hm, label, plusMinutes } from "./time";

export interface VenueDto {
  id: string; name: string; location: string; pricePerHour: number; rating: number; reviews: number;
  sports: string[]; image: string; prices?: Record<string, number>;
}
export interface GeoDto { lat: number; lng: number; mapUrl?: string; placeName?: string }
export interface SlotTemplateDto { id: number; label: string; startTime: string; endTime: string }
export interface VenueDetailDto extends VenueDto { images: string[]; geo?: GeoDto; slots: SlotTemplateDto[]; description: string; amenities: string[] }
export interface PageResponse<T> { items: T[]; page: number; size: number; totalItems: number; totalPages: number }
export const MAX_PAGE_SIZE = 50;

interface VenueRow { id: number; name: string; location: string; price_per_hour: number; rating: number; review_count: number; image: string }
interface SportInfo { id: number; name: string; status: string }

/** Loads the sports and per-sport prices of several venues in two queries (no N+1). */
async function extras(ids: number[]) {
  const sports = new Map<number, SportInfo[]>();
  const prices = new Map<number, Map<number, number>>();
  if (ids.length === 0) return { sports, prices };
  for (const r of await rows<{ venue_id: number; id: number; name: string; status: string }>(
    `select vs.venue_id, s.id, s.name, s.status from venue_sports vs join sports s on s.id = vs.sport_id
      where vs.venue_id = any($1::bigint[]) order by s.id`, [ids])) {
    (sports.get(r.venue_id) ?? sports.set(r.venue_id, []).get(r.venue_id)!).push({ id: r.id, name: r.name, status: r.status });
  }
  for (const r of await rows<{ venue_id: number; sport_id: number; price_per_hour: number }>(
    "select venue_id, sport_id, price_per_hour from venue_sport_prices where venue_id = any($1::bigint[])", [ids])) {
    (prices.get(r.venue_id) ?? prices.set(r.venue_id, new Map()).get(r.venue_id)!).set(r.sport_id, r.price_per_hour);
  }
  return { sports, prices };
}

function toDto(v: VenueRow, sports: SportInfo[], priceMap: Map<number, number> | undefined): VenueDto {
  const priceFor = (s: SportInfo) => priceMap?.get(s.id) ?? v.price_per_hour;
  const hasSportPrices = sports.some((s) => priceMap?.has(s.id));
  const lowest = sports.length ? Math.min(...sports.map(priceFor)) : v.price_per_hour;
  const dto: VenueDto = {
    id: String(v.id), name: v.name, location: v.location, pricePerHour: lowest, rating: v.rating, reviews: v.review_count,
    sports: sports.map((s) => s.name), image: v.image,
  };
  if (hasSportPrices) dto.prices = Object.fromEntries(sports.map((s) => [s.name, priceFor(s)]));
  return dto;
}

const escapeLike = (s: string) => s.replace(/!/g, "!!").replace(/%/g, "!%").replace(/_/g, "!_");

export async function searchVenues(sportFilter: string[], q: string | null, page: number, size: number): Promise<PageResponse<VenueDto>> {
  const wanted = [...new Set(sportFilter.map((s) => s.trim().toLowerCase()).filter(Boolean))];
  const query = (q ?? "").trim().slice(0, 100);
  const safePage = Math.max(Number.isFinite(page) ? Math.trunc(page) : 0, 0);
  const safeSize = Math.min(Math.max(Number.isFinite(size) ? Math.trunc(size) : 20, 1), MAX_PAGE_SIZE);
  const pattern = `%${escapeLike(query.toLowerCase())}%`;
  const where = `v.status = 'ACTIVE'
    and (lower(v.name) like $1 escape '!' or lower(v.location) like $1 escape '!')
    and ($2::boolean or exists (select 1 from venue_sports vs join sports s on s.id = vs.sport_id
                                 where vs.venue_id = v.id and lower(s.name) = any($3::text[])))`;
  const args = [pattern, wanted.length === 0, wanted];
  const total = (await one<{ n: number }>(`select count(*) as n from venues v where ${where}`, args))!.n;
  const list = await rows<VenueRow>(
    `select v.id, v.name, v.location, v.price_per_hour, v.rating, v.review_count, v.image from venues v
      where ${where} order by v.rating desc, v.id asc limit $4 offset $5`, [...args, safeSize, safePage * safeSize]);
  const ex = await extras(list.map((v) => v.id));
  return {
    items: list.map((v) => toDto(v, ex.sports.get(v.id) ?? [], ex.prices.get(v.id))),
    page: safePage, size: safeSize, totalItems: total, totalPages: Math.ceil(total / safeSize),
  };
}

export async function venueDetail(id: number): Promise<VenueDetailDto> {
  const v = await one<VenueRow & { latitude: number | null; longitude: number | null; map_url: string | null; place_name: string | null; description: string; amenities: string }>(
    `select id, name, location, price_per_hour, rating, review_count, image, latitude, longitude, map_url, place_name, description, amenities
       from venues where id = $1 and status = 'ACTIVE'`, [id]);
  if (!v) throw new ApiError("NOT_FOUND", "Venue not found");
  const ex = await extras([v.id]);
  const base = toDto(v, ex.sports.get(v.id) ?? [], ex.prices.get(v.id));
  const images = (await rows<{ url: string }>("select url from venue_images where venue_id = $1 order by position", [id])).map((r) => r.url);
  const slots = await rows<{ id: number; start_time: string; duration_minutes: number }>(
    "select id, start_time, duration_minutes from venue_slots where venue_id = $1 and active order by start_time", [id]);
  const detail: VenueDetailDto = {
    ...base, images: images.length ? images : [v.image], description: v.description ?? "", amenities: v.amenities ? v.amenities.split("|") : [],
    slots: slots.map((s) => ({ id: s.id, label: label(s.start_time), startTime: hm(s.start_time), endTime: plusMinutes(s.start_time, s.duration_minutes) })),
  };
  if (v.latitude != null && v.longitude != null) {
    detail.geo = { lat: v.latitude, lng: v.longitude, ...(v.map_url ? { mapUrl: v.map_url } : {}), ...(v.place_name ? { placeName: v.place_name } : {}) };
  }
  return detail;
}
