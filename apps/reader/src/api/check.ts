import { API_ROUTES, type MeResponse } from "@wn/shared";
import { apiGet } from "./client";

/** One-off GET /api/me used by the entry screen (the ID is not stored yet). */
export function checkMe(userId: string): Promise<MeResponse> {
  return apiGet<MeResponse>(API_ROUTES.me, { userId });
}
