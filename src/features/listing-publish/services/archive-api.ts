import { callApi, type ApiResult } from "@/features/auth/client";

import type { ListingArchive, ListingArchiveRequest, ListingStateChange } from "../types";

import type { ListingDeps } from "./listing-api";

const DEFAULT_DEPS: ListingDeps = { callApi };

// The two staff calls of archiving a listing (listing-publish E06-S9, spec sections 4.1 and 4.2). The command carries
// the listing's data version the archive read answered (listing BR-3), one of the four groups a person gives and the
// note as typed or null: the server normalizes and checks it. The server decides every call; the read's hint does not.

/** GET whether and why the listing is archived, and whether the viewer may archive it (a hint). */
export function getListingArchive(listingId: string, deps: ListingDeps = DEFAULT_DEPS): Promise<ApiResult<ListingArchive>> {
  return deps.callApi((client) => client.GET("/api/v1/staff/listings/{listingId}/archive", { params: { path: { listingId } } }));
}

/** POST the archive of a listing in any unarchived state, with a reason group and an optional note (US-9 AC-2). */
export function archiveListing(
  listingId: string,
  body: ListingArchiveRequest,
  deps: ListingDeps = DEFAULT_DEPS,
): Promise<ApiResult<ListingStateChange>> {
  return deps.callApi((client) => client.POST("/api/v1/staff/listings/{listingId}/archive", { params: { path: { listingId } }, body }));
}
