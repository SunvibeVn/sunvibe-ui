import type { ApiResult } from "@/features/auth/client";

import type { ListingPhotoItem, ListingRevisionPhotos } from "../types";

import { formatCalendarDate } from "./freshness-model";
import { photoNoteKey, photoStatusKey, spaceLabelKey } from "./photo-text";
import type { ListingKey, Phrase } from "./revision-text";

/** One photo as the section lists it: its number in the list, its space, caption, day, photographer, status and note. */
export type PhotoTile = {
  photoId: string;
  number: number;
  labelKey: ListingKey;
  /** Text only, never quoted elsewhere; null for none. */
  caption: string | null;
  capturedOn: string;
  photographer: Phrase;
  statusKey: ListingKey;
  /** The sentence under the status: the check that runs, why the file was not accepted, or the way out; null for none. */
  noteKey: ListingKey | null;
};

export type PhotosReady = {
  kind: "ready";
  /** What the agreement allows: the photos of the inside, then of the outside. */
  consentKeys: readonly [ListingKey, ListingKey];
  exteriorAllowed: boolean;
  count: number;
  limit: number;
  tiles: PhotoTile[];
  /** The server's answer to "may this viewer add a photo now"; the section repeats none of its rules. */
  mayUpload: boolean;
  /** Whether a photo's file is still being checked: its status will change by itself. */
  checking: boolean;
};

/** `hidden`: a session answer, which the session screens show, or the one 404 of a listing out of the viewer's scope. */
export type PhotosModel = { kind: "hidden" } | { kind: "error" } | PhotosReady;

/** "Photographer: {name}", or "a staff member" when the directory names nobody; never an id. */
function photographerOf(name: string | null): Phrase {
  return { key: "photos.photographer", values: { name: name ?? { key: "photos.staffMember" } } };
}

/** The ids of the photos whose file is being checked, joined by a space; "" for none (listing-publish E06-S12). */
export function checkingIds(photos: readonly ListingPhotoItem[]): string {
  return photos
    .filter((photo) => photo.status === "RECEIVED")
    .map((photo) => photo.photoId)
    .join(" ");
}

/** The section's model from the photos read (listing-publish E06-S11, spec section 6, S11-AC-13), in the read's order. */
export function photosModel(result: ApiResult<ListingRevisionPhotos>): PhotosModel {
  if (result.ok) {
    const { photos, consent, limit, mayUpload } = result.data;
    return {
      kind: "ready",
      consentKeys: [
        consent.interior ? "photos.consent.interiorOn" : "photos.consent.interiorOff",
        consent.exterior ? "photos.consent.exteriorOn" : "photos.consent.exteriorOff",
      ],
      exteriorAllowed: consent.exterior,
      count: photos.length,
      limit,
      tiles: photos.map((photo, index) => ({
        photoId: photo.photoId,
        number: index + 1,
        labelKey: spaceLabelKey(photo.spaceLabel),
        caption: photo.caption,
        capturedOn: formatCalendarDate(photo.capturedOn),
        photographer: photographerOf(photo.photographerName),
        statusKey: photoStatusKey(photo.status),
        noteKey: photoNoteKey(photo),
      })),
      mayUpload,
      checking: checkingIds(photos) !== "",
    };
  }
  switch (result.kind) {
    case "signed-out":
    case "unavailable":
      return { kind: "hidden" };
    case "network":
      return { kind: "error" };
    case "http":
      return result.status === 404 ? { kind: "hidden" } : { kind: "error" };
  }
}
