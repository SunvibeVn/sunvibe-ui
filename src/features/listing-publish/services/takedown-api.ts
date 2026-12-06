import { callApi, type ApiResult } from "@/features/auth/client";

import type { ListingEarlierListings, ListingTakedownMarks } from "../types";

import type { ListingDeps } from "./listing-api";

const DEFAULT_DEPS: ListingDeps = { callApi };

// The two staff reads of the open takedown mark (listing-publish E06-S9, spec sections 4.3 and 4.4). The marks read
// answers every role of the listing read; the earlier-listings read only the four reviewing roles, so only the review
// page calls it (spec section 6). The server decides who reads what.

/** GET the listing's open takedown marks: the count, and the details where the viewer may read them. */
export function getListingTakedownMarks(listingId: string, deps: ListingDeps = DEFAULT_DEPS): Promise<ApiResult<ListingTakedownMarks>> {
  return deps.callApi((client) => client.GET("/api/v1/staff/listings/{listingId}/takedown-marks", { params: { path: { listingId } } }));
}

/** GET the earlier listings of the unit and mode with their takedowns, and the property's other units' marked listings. */
export function getListingEarlierListings(listingId: string, deps: ListingDeps = DEFAULT_DEPS): Promise<ApiResult<ListingEarlierListings>> {
  return deps.callApi((client) => client.GET("/api/v1/staff/listings/{listingId}/earlier-listings", { params: { path: { listingId } } }));
}
