import { callApi, type ApiResult } from "@/features/auth/client";

import type { ListingDeps } from "./listing-api";

// The private images of a listing photo (listing-publish E06-S13, spec section 6, handoff section 6): read with the
// session client as a blob, never through an <img src> to the API, which carries no Bearer. Never from or into the HTTP
// cache, and stopped by the caller's signal when its image is not shown any more.

export type PhotoVariant = "thumbnail" | "preview" | "full";

/** `not-jpeg`: a 200 of another type, of which no object URL is ever made. */
export type PhotoImageResult = ApiResult<Blob> | { ok: false; kind: "not-jpeg" };

/** The server's own limits, the body included. */
const TIMEOUT_MS: Readonly<Record<PhotoVariant, number>> = { thumbnail: 60_000, preview: 60_000, full: 300_000 };

const DEFAULT_DEPS: ListingDeps = { callApi };

const isJpeg = (contentType: string | null): boolean => contentType?.split(";")[0].trim().toLowerCase() === "image/jpeg";

/** GET one image of a listing's photo. A read stopped by `signal` answers `network`, as any lost one. */
export async function getListingPhotoImage(
  listingId: string,
  photoId: string,
  variant: PhotoVariant,
  { signal }: { signal: AbortSignal },
  deps: ListingDeps = DEFAULT_DEPS,
): Promise<PhotoImageResult> {
  if (signal.aborted) return { ok: false, kind: "network" };
  let contentType: string | null = null;
  const result = await deps.callApi(
    async (client) => {
      const answer = await client.GET("/api/v1/staff/listings/{listingId}/photos/{photoId}/content/{variant}", {
        params: { path: { listingId, photoId, variant } },
        parseAs: "blob",
        cache: "no-store",
        signal,
      });
      contentType = answer.response.headers.get("Content-Type");
      return answer;
    },
    { timeoutMs: TIMEOUT_MS[variant] },
  );
  if (!result.ok) return result;
  if (!isJpeg(contentType) || !(result.data instanceof Blob)) return { ok: false, kind: "not-jpeg" };
  return { ...result, data: new Blob([result.data], { type: "image/jpeg" }) };
}
