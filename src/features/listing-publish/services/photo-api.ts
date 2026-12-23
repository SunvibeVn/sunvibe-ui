import { callApi, type ApiResult } from "@/features/auth/client";

import type {
  ListingPhotoArrangementRequest,
  ListingPhotoCreateRequest,
  ListingPhotographer,
  ListingPhotoItem,
  ListingRevisionPhotos,
} from "../types";

import type { ListingDeps } from "./listing-api";

const DEFAULT_DEPS: ListingDeps = { callApi };

/** GET a revision's photos, what the photo permission allows and whether the caller may add one now (S11-AC-13). */
export function getListingRevisionPhotos(
  listingId: string,
  revisionNo: number,
  deps: ListingDeps = DEFAULT_DEPS,
): Promise<ApiResult<ListingRevisionPhotos>> {
  return deps.callApi((client) =>
    client.GET("/api/v1/staff/listings/{listingId}/revisions/{revisionNo}/photos", {
      params: { path: { listingId, revisionNo: String(revisionNo) } },
    }),
  );
}

/**
 * POST the record of one photo of a Draft, before its bytes are sent (listing-publish US-2 AC-1, spec section 4.2): 201
 * for a new photo, 200 for the same upload key with the same body. The server decides the permission and every value.
 */
export function createListingPhoto(
  listingId: string,
  revisionNo: number,
  body: ListingPhotoCreateRequest,
  deps: ListingDeps = DEFAULT_DEPS,
): Promise<ApiResult<ListingPhotoItem>> {
  return deps.callApi((client) =>
    client.POST("/api/v1/staff/listings/{listingId}/revisions/{revisionNo}/photos", {
      params: { path: { listingId, revisionNo: String(revisionNo) } },
      body,
    }),
  );
}

/**
 * PUT the order of a Draft's photos and its cover, or none yet (listing-publish E06-S13, US-3 AC-4): the whole list, each
 * photo once. The server refuses a list that is not the Draft's photos now. Answers 204 without a body.
 */
export function arrangeListingPhotos(
  listingId: string,
  revisionNo: number,
  body: ListingPhotoArrangementRequest,
  deps: ListingDeps = DEFAULT_DEPS,
): Promise<ApiResult<unknown>> {
  return deps.callApi((client) =>
    client.PUT("/api/v1/staff/listings/{listingId}/revisions/{revisionNo}/photos/arrangement", {
      params: { path: { listingId, revisionNo: String(revisionNo) } },
      body,
    }),
  );
}

/**
 * DELETE one photo from a Draft; the server keeps its record (spec section 4.4). With `breaksRules` the photo may not be
 * used again, in this listing or another (E06-S13, S13-AC-5); the parameter is sent only then. Answers 204 without a body.
 */
export function removeListingPhoto(
  listingId: string,
  revisionNo: number,
  photoId: string,
  deps: ListingDeps = DEFAULT_DEPS,
  options: { breaksRules?: boolean } = {},
): Promise<ApiResult<unknown>> {
  const path = { listingId, revisionNo: String(revisionNo), photoId };
  return deps.callApi((client) =>
    client.DELETE("/api/v1/staff/listings/{listingId}/revisions/{revisionNo}/photos/{photoId}", {
      params: options.breaksRules === true ? { path, query: { breaksRules: true } } : { path },
    }),
  );
}

/** GET the active staff a photo of the listing may name as its photographer; the drafter only (spec section 4.6). */
export function getListingPhotographers(
  listingId: string,
  deps: ListingDeps = DEFAULT_DEPS,
): Promise<ApiResult<{ items: ListingPhotographer[] }>> {
  return deps.callApi((client) =>
    client.GET("/api/v1/staff/listings/{listingId}/photographers", { params: { path: { listingId } } }),
  );
}
