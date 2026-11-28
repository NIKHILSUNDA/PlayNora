import { apiRequest } from "@/services/api";
import type { ApiResponse } from "@/types";

type Query = Record<string, string | number | boolean | null | undefined>;
interface Opts { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown; form?: FormData; query?: Query }

/**
 * Admin calls reuse the site-wide session: the access token lives in memory and is attached by the shared client,
 * which also refreshes it once on a 401. Every /api/v1/admin/** call is authorised by role on the server.
 */
export function http<T>(path: string, o: Opts = {}): Promise<ApiResponse<T>> {
  return apiRequest<T>(path, { method: o.method ?? "GET", body: o.body, form: o.form, query: o.query });
}
