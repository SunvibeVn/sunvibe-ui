import { callApi, type ApiResult } from "@/features/auth/client";

import type { ListingHistory } from "../types";

import type { ListingDeps } from "./listing-api";

const DEFAULT_DEPS: ListingDeps = { callApi };

/**
 * GET one page of a listing's history, newest first (listing-publish US-10 AC-1, E06-S16a, E06S16a-D6): the first page
 * without a cursor, the next one with the `nextCursor` of the page before.
 */
export function getListingHistory(
  listingId: string,
  cursorOrNull: string | null,
  deps: ListingDeps = DEFAULT_DEPS,
): Promise<ApiResult<ListingHistory>> {
  return deps.callApi((client) =>
    client.GET(
      "/api/v1/staff/listings/{listingId}/history",
      cursorOrNull === null
        ? { params: { path: { listingId } } }
        : { params: { path: { listingId }, query: { cursor: cursorOrNull } } },
    ),
  );
}
