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
  cover: boolean;
  /** The agreement does not allow this photo now, by its consent and the photo's space (E06-S13). */
  notCovered: boolean;
  /** The photo's file arrived. */
  hasContent: boolean;
  /** The photo is READY: only then the API has an image of it. */
  showable: boolean;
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
  /** Whether the unit may be advertised now; when not, one sentence stands in place of the consent and of every mark. */
  advertisingAllowed: boolean;
  /** Uploads are paused for everybody. */
  intakePaused: boolean;
  /** The API serves the photos' images now. */
  servingEnabled: boolean;
};

/** `hidden`: a session answer, which the session screens show, or the one 404 of a listing out of the viewer's scope. */
export type PhotosModel = { kind: "hidden" } | { kind: "error" } | PhotosReady;

/** What became of the last press of "Try again" of a photo read that failed (E06S13-P20). */
export type PhotoRetry = "none" | "running" | "failedAgain";

/** A revision's photo list as the read-only places show it: null while it is first read (E06S13-P14). */
export type PhotoListRead = {
  model: PhotosModel | null;
  /** A later read failed: the list shown may be out of date. */
  outdated: boolean;
  retry: PhotoRetry;
  onRetry: () => void;
};

/** "Photographer: {name}", or "a staff member" when the directory names nobody; never an id. */
function photographerOf(name: string | null): Phrase {
  return { key: "photos.photographer", values: { name: name ?? { key: "photos.staffMember" } } };
}

/** Whether the agreement's consent allows a photo of this space now: every photo needs the interior one, an exterior photo both. */
function coveredBy(consent: ListingRevisionPhotos["consent"], spaceLabel: ListingPhotoItem["spaceLabel"]): boolean {
  return consent.interior && (spaceLabel !== "EXTERIOR" || consent.exterior);
}

/** The ids of the photos whose file is being checked, joined by a space; "" for none (listing-publish E06-S12). */
export function checkingIds(photos: readonly ListingPhotoItem[]): string {
  return photos
    .filter((photo) => photo.status === "RECEIVED")
    .map((photo) => photo.photoId)
    .join(" ");
}

/**
 * Whether a check ended since the earlier list, given as its `checkingIds` (listing-publish E06-S13, spec section 6): one
 * of its photos is still listed and is not being checked any more. With no earlier list (null) a check may have ended
 * unseen, so photos of which none is being checked say so too.
 */
export function checkEnded(earlier: string | null, photos: readonly ListingPhotoItem[]): boolean {
  if (earlier === null) return photos.length > 0 && checkingIds(photos) === "";
  const wereChecked = new Set(earlier.split(" "));
  return photos.some((photo) => wereChecked.has(photo.photoId) && photo.status !== "RECEIVED");
}

/** The section's model from the photos read (listing-publish E06-S11, spec section 6, S11-AC-13), in the read's order. */
export function photosModel(result: ApiResult<ListingRevisionPhotos>): PhotosModel {
  if (result.ok) {
    const { photos, consent, limit, mayUpload, intakePaused, servingEnabled } = result.data;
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
        cover: photo.cover,
        notCovered: consent.advertisingAllowed && !coveredBy(consent, photo.spaceLabel),
        hasContent: photo.status !== "AWAITING_CONTENT",
        showable: photo.status === "READY",
      })),
      mayUpload,
      checking: checkingIds(photos) !== "",
      advertisingAllowed: consent.advertisingAllowed,
      intakePaused,
      servingEnabled,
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
