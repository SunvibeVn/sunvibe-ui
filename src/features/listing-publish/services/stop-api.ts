import { callApi, type ApiResult } from "@/features/auth/client";

import type { ListingStateChange, ListingStops, ListingStopsPause, ListingStopsTakedown } from "../types";

import type { ListingDeps } from "./listing-api";

const DEFAULT_DEPS: ListingDeps = { callApi };

// The five staff calls of pausing, resuming, urgently unpublishing and reinstating a listing (listing-publish E06-S8,
// spec sections 4.1 to 4.5). Each command carries the listing's data version the controls read answered (listing BR-3)
// and the note as typed: the server normalizes and checks it. The server decides every call; the read's hints do not.

/** A pause or an urgent unpublish: the data version, one group of its closed list and the note (E06S8-D3). */
export type PauseBody = { dataVersion: number; reasonGroup: ListingStopsPause["reasonGroup"]; note: string };
export type TakedownBody = { dataVersion: number; reasonGroup: ListingStopsTakedown["reasonGroup"]; note: string };
/** A reinstatement: the data version and the note; the listing returns to the state it had (E06S8-D13). */
export type ReinstatementBody = { dataVersion: number; note: string };

/** GET what stops the listing: its state, the open pause and takedown with their notes, and the viewer's hints. */
export function getListingStops(listingId: string, deps: ListingDeps = DEFAULT_DEPS): Promise<ApiResult<ListingStops>> {
  return deps.callApi((client) => client.GET("/api/v1/staff/listings/{listingId}/stops", { params: { path: { listingId } } }));
}

/** POST a pause of a Published listing (listing-publish US-8 AC-1). */
export function pauseListing(listingId: string, body: PauseBody, deps: ListingDeps = DEFAULT_DEPS): Promise<ApiResult<ListingStateChange>> {
  return deps.callApi((client) => client.POST("/api/v1/staff/listings/{listingId}/pause", { params: { path: { listingId } }, body }));
}

/** POST the resume of a Paused listing; no reason (US-8 AC-2, E06S8-D3). */
export function resumeListing(listingId: string, dataVersion: number, deps: ListingDeps = DEFAULT_DEPS): Promise<ApiResult<ListingStateChange>> {
  return deps.callApi((client) =>
    client.POST("/api/v1/staff/listings/{listingId}/resumption", { params: { path: { listingId } }, body: { dataVersion } }),
  );
}

/** POST an urgent unpublish of an Unpublished, Published or Paused listing (US-8 AC-3). */
export function takeDownListing(listingId: string, body: TakedownBody, deps: ListingDeps = DEFAULT_DEPS): Promise<ApiResult<ListingStateChange>> {
  return deps.callApi((client) => client.POST("/api/v1/staff/listings/{listingId}/takedown", { params: { path: { listingId } }, body }));
}

/** POST the reinstatement of an Urgently unpublished listing by an independent listing reviewer (US-8 AC-4, E-14). */
export function reinstateListing(
  listingId: string,
  body: ReinstatementBody,
  deps: ListingDeps = DEFAULT_DEPS,
): Promise<ApiResult<ListingStateChange>> {
  return deps.callApi((client) =>
    client.POST("/api/v1/staff/listings/{listingId}/reinstatement", { params: { path: { listingId } }, body }),
  );
}
