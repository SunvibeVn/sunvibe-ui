import { type ApiResult, uploadWithBearer, type UploadWithBearer } from "@/features/auth/client";

import type { ListingPhotoItem } from "../types";

// The content upload of a listing photo (listing-publish E06-S11, spec section 4.3): `PUT .../photos/{id}/content` with
// the raw bytes, `Content-Type: application/octet-stream` and the RFC 9530 `Content-Digest`, through the auth client's
// `uploadWithBearer` (progress; the in-memory Bearer, one refresh and retry on a 401; no credentials; only the API
// origin; the token never leaves the auth module). A stall, a network error and a refused connection all answer
// `network`: the state is unknown, so the photos are read again before anything is sent again.

export type PhotoContentInput = {
  listingId: string;
  photoId: string;
  /** The file as picked: the browser writes `Content-Length` from it, which must be the record's `sizeBytes`. */
  file: File;
  /** `sha-256=:<base64>:` of the same bytes (RFC 9530), equal to the record's `contentSha256`. */
  contentDigest: string;
  onProgress?: (sent: number, total: number) => void;
};

/** No progress for this long ends the upload as state unknown. */
export const PHOTO_STALL_MS = 60_000;

export function createPhotoTransport(deps: { uploadWithBearer: UploadWithBearer }) {
  /** Sends the file once (and once more after a refreshed token); never throws. */
  return async function upload(input: PhotoContentInput): Promise<ApiResult<ListingPhotoItem>> {
    const result = await deps.uploadWithBearer({
      path: `/api/v1/staff/listings/${encodeURIComponent(input.listingId)}/photos/${encodeURIComponent(input.photoId)}/content`,
      body: input.file,
      headers: { "Content-Type": "application/octet-stream", "Content-Digest": input.contentDigest },
      onProgress: input.onProgress,
      stallMs: PHOTO_STALL_MS,
    });
    // No signal is handed over, so the upload never answers "aborted"; a 202 body is the contract's ListingPhotoItem.
    return result as ApiResult<ListingPhotoItem>;
  };
}

const defaultUpload = createPhotoTransport({ uploadWithBearer });

/** The tab's upload of a listing photo's content. Never throws. */
export function uploadPhotoContent(input: PhotoContentInput): Promise<ApiResult<ListingPhotoItem>> {
  return defaultUpload(input);
}
