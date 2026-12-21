import type { ApiResult } from "@/features/auth/client";

import type { PhotoUploadInput } from "../schemas/photo-upload.schema";
import type { ListingPhotoCreateRequest, ListingPhotoItem } from "../types";

import { contentDigestHeader, type ContentHash, photoBody } from "./photo-form";

type PhotoAnswer = ApiResult<ListingPhotoItem>;

/** What one send of the file needs besides the listing. */
export type PhotoContent = { photoId: string; file: File; contentDigest: string };

/**
 * How an upload ended: the photo is received, or the step that ended it with its answer, a refusal or none. After
 * either end a record of the photo may exist on the server, since the create was sent.
 */
export type PhotoUploadOutcome =
  | { kind: "received" }
  | { kind: "refused"; step: "create" | "content"; answer: Exclude<PhotoAnswer, { ok: true }> };

export type PhotoUploadDeps = {
  /** The SHA-256 of the file; rejects when the browser cannot read it, before anything is sent. */
  hash: (file: File) => Promise<ContentHash>;
  create: (body: ListingPhotoCreateRequest) => Promise<PhotoAnswer>;
  put: (content: PhotoContent) => Promise<PhotoAnswer>;
  /** Runs once, for a received photo only: what shows the photos reads them again. */
  readAgain: () => void;
};

/**
 * One upload (listing-publish US-3 AC-1, spec sections 3.2 and 6, E06S11-P17): the file's hash, the photo's record, the
 * file, and the photos read again. A lost answer of the create is asked for once more with the same key, which answers
 * the same photo; any other answer but a photo ends the upload. The file goes only to a photo that waits for it: a
 * replayed photo that is received, or finished meanwhile, is not sent again. The upload key is the form's.
 */
export async function uploadPhoto(input: { values: PhotoUploadInput; uploadKey: string }, deps: PhotoUploadDeps): Promise<PhotoUploadOutcome> {
  const { file } = input.values;
  const hash = await deps.hash(file);
  const body = photoBody(input.values, input.uploadKey, hash.hex);

  let created = await deps.create(body);
  if (!created.ok && created.kind === "network") created = await deps.create(body);
  if (!created.ok) return { kind: "refused", step: "create", answer: created };

  if (created.data.status === "AWAITING_CONTENT") {
    const sent = await deps.put({ photoId: created.data.photoId, file, contentDigest: contentDigestHeader(hash.base64) });
    if (!sent.ok) return { kind: "refused", step: "content", answer: sent };
  }
  deps.readAgain();
  return { kind: "received" };
}
