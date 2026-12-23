import type { ApiResult } from "@/features/auth/client";

import type { ListingPhotoItem } from "../types";

import type { PhotoProblem, PhotoStatement, SpaceLabel } from "./photo-form";
import type { PhotoImageState } from "./photo-image-flow";
import { answerKey, answerOf, type ListingKey } from "./revision-text";

// Codes of a revision's photos (listing-publish E06-S11, spec section 6, E06S11-D17) to the keys of
// `ListingPublish.photos`: every text is English (G2 D-48). `Record` over each closed union: a code without a key fails
// typecheck. A code this UI does not know reads its `unknown` text, so it is shown and never dropped (as E06S1-P9 does).

const LABEL_KEYS: Record<SpaceLabel, ListingKey> = {
  LIVING_ROOM: "photos.labels.LIVING_ROOM",
  BEDROOM: "photos.labels.BEDROOM",
  KITCHEN: "photos.labels.KITCHEN",
  BATHROOM: "photos.labels.BATHROOM",
  BALCONY: "photos.labels.BALCONY",
  COMMON_AREA: "photos.labels.COMMON_AREA",
  EXTERIOR: "photos.labels.EXTERIOR",
  OTHER: "photos.labels.OTHER",
};

/** The eight spaces of BR-5, in the form's order. */
export const SPACE_LABELS = Object.keys(LABEL_KEYS) as SpaceLabel[];

const STATUS_KEYS: Record<ListingPhotoItem["status"], ListingKey> = {
  AWAITING_CONTENT: "photos.statuses.AWAITING_CONTENT",
  RECEIVED: "photos.statuses.RECEIVED",
  READY: "photos.statuses.READY",
  REJECTED: "photos.statuses.REJECTED",
  FAILED: "photos.statuses.FAILED",
};

/** Why a file was not accepted (listing-publish E06-S12), in the words the survey photos use for the same reasons. */
const REJECTION_KEYS: Record<NonNullable<ListingPhotoItem["rejectionReason"]>, ListingKey> = {
  UNSUPPORTED_FORMAT: "photos.rejections.UNSUPPORTED_FORMAT",
  UNREADABLE: "photos.rejections.UNREADABLE",
  ANIMATED: "photos.rejections.ANIMATED",
  MOTION_PHOTO: "photos.rejections.MOTION_PHOTO",
  COMPOSITE_FILE: "photos.rejections.COMPOSITE_FILE",
  TOO_MANY_PIXELS: "photos.rejections.TOO_MANY_PIXELS",
  MALWARE_DETECTED: "photos.rejections.MALWARE_DETECTED",
  SCAN_LIMIT_EXCEEDED: "photos.rejections.SCAN_LIMIT_EXCEEDED",
};

const STATEMENT_KEYS: Record<PhotoStatement, ListingKey> = {
  takenAtUnit: "photos.form.takenAtUnit",
  unitUnoccupied: "photos.form.unitUnoccupied",
  takenWhilePermitted: "photos.form.takenWhilePermitted",
};

/** The three statements, in the form's order. */
export const PHOTO_STATEMENTS = Object.keys(STATEMENT_KEYS) as PhotoStatement[];

const PROBLEM_KEYS: Record<PhotoProblem, ListingKey> = {
  fileRequired: "photos.form.fileRequired",
  fileTooLarge: "photos.form.fileTooLarge",
  photographerRequired: "photos.refusals.photographerId.NOT_ACTIVE_STAFF",
  capturedOnRequired: "photos.form.capturedOnRequired",
  capturedOnTooEarly: "photos.refusals.capturedOn.TOO_EARLY",
  capturedOnInFuture: "photos.refusals.capturedOn.IN_FUTURE",
  spaceRequired: "photos.form.spaceRequired",
  captionTooLong: "photos.form.captionTooLong",
  captionLines: "photos.form.captionLines",
  captionCharacters: "photos.form.captionCharacters",
  statementsRequired: "photos.form.statementsRequired",
};

/** The refusals with a sentence of their own, by code. */
const REFUSAL_KEYS: Readonly<Record<string, ListingKey>> = {
  PHOTO_PERMISSION_OFF: "photos.refusals.PHOTO_PERMISSION_OFF",
  EXTERIOR_PERMISSION_OFF: "photos.refusals.EXTERIOR_PERMISSION_OFF",
  PHOTO_LIMIT_REACHED: "photos.refusals.PHOTO_LIMIT_REACHED",
  MEDIA_UPLOAD_DISABLED: "photos.refusals.MEDIA_UPLOAD_DISABLED",
  MEDIA_UPLOAD_EXPIRED: "photos.refusals.MEDIA_UPLOAD_EXPIRED",
  PHOTO_SAME_AS_SURVEY: "photos.refusals.PHOTO_SAME_AS_SURVEY",
  PHOTO_SAME_AS_OTHER_PROPERTY: "photos.refusals.PHOTO_SAME_AS_OTHER_PROPERTY",
  MEDIA_INTAKE_PAUSED: "photos.refusals.MEDIA_INTAKE_PAUSED",
  ADVERTISING_RIGHT_OFF: "photos.refusals.ADVERTISING_RIGHT_OFF",
  PHOTO_NOT_REUSABLE: "photos.refusals.PHOTO_NOT_REUSABLE",
  PHOTO_LIST_CHANGED: "photos.refusals.PHOTO_LIST_CHANGED",
};

/** The entries of a 422 `PHOTO_DETAILS_REFUSED`, by their `field`. */
const DETAIL_KEYS: Readonly<Record<string, ListingKey>> = {
  "capturedOn.TOO_EARLY": "photos.refusals.capturedOn.TOO_EARLY",
  "capturedOn.IN_FUTURE": "photos.refusals.capturedOn.IN_FUTURE",
  "photographerId.NOT_ACTIVE_STAFF": "photos.refusals.photographerId.NOT_ACTIVE_STAFF",
  "caption.PHONE_NUMBER": "photos.refusals.caption.PHONE_NUMBER",
  "caption.EMAIL": "photos.refusals.caption.EMAIL",
  "caption.LINK": "photos.refusals.caption.LINK",
  "caption.SOCIAL_HANDLE": "photos.refusals.caption.SOCIAL_HANDLE",
  "caption.FORBIDDEN_WORD": "photos.refusals.caption.FORBIDDEN_WORD",
};

const FAILED = answerKey("failed");

/** The key of `code` in `table`, or `other` for a code the table does not hold (an own property only). */
function keyOf(table: Readonly<Record<string, ListingKey>>, code: string, other: ListingKey): ListingKey {
  return Object.hasOwn(table, code) ? (table[code] as ListingKey) : other;
}

/** The space a photo shows: "Living room", or "Unknown space". */
export function spaceLabelKey(code: string): ListingKey {
  return keyOf(LABEL_KEYS, code, "photos.labels.unknown");
}

/** Where the photo stands: from "Waiting for the file" to "Ready", "Not accepted" or "Not processed"; or "Unknown status". */
export function photoStatusKey(code: string): ListingKey {
  return keyOf(STATUS_KEYS, code, "photos.statuses.unknown");
}

/**
 * The sentence under a photo's status (listing-publish E06-S12, spec section 6): the check that runs or takes longer, why
 * the file was not accepted, or the way out of a failure, whose cause the server does not tell. None for the other states.
 */
export function photoNoteKey(item: ListingPhotoItem): ListingKey | null {
  switch (item.status) {
    case "RECEIVED":
      return item.processingDelayed ? "photos.notes.delayed" : "photos.notes.checking";
    case "REJECTED":
      return keyOf(REJECTION_KEYS, item.rejectionReason ?? "", "photos.rejections.unknown");
    case "FAILED":
      return "photos.notes.failed";
    default:
      return null;
  }
}

/** Why a photo's image is not shown (listing-publish E06-S13, spec section 6); null while it is read and when it is there. */
export function photoImageKey(image: PhotoImageState | null): ListingKey | null {
  switch (image?.kind) {
    case "budget":
      return "photos.images.budget";
    case "unshowable":
      return "photos.images.unshowable";
    case "unavailable":
      return "photos.images.unavailable";
    default:
      return null;
  }
}

/** One of the three statements beside its checkbox. */
export function statementKey(statement: PhotoStatement): ListingKey {
  return STATEMENT_KEYS[statement];
}

/** The sentence of a check of the form, as `useFieldErrors` holds it. */
export function photoProblemKey(code: string): ListingKey {
  return keyOf(PROBLEM_KEYS, code, FAILED);
}

/** An answer of a photo command that is no success. */
export type PhotoAnswer = Exclude<ApiResult<unknown>, { ok: true }>;

/**
 * The sentences of a refused upload, removal or arrangement (spec section 6), read by status, `code` and the entries'
 * `field`, never by message (ADR-010): one per entry of refused details, in the server's order; the photo codes' own sentence; for any
 * other code the sentence the revision's commands read. None for a session answer, which the session screens show.
 */
export function photoRefusalKeys(answer: PhotoAnswer): ListingKey[] {
  if (answer.kind === "http" && answer.code === "PHOTO_DETAILS_REFUSED") {
    const keys = answer.fieldErrors.map(({ field }) => keyOf(DETAIL_KEYS, field, FAILED));
    return keys.length === 0 ? [FAILED] : [...new Set(keys)];
  }
  const generic = answerOf(answer, "other");
  if (generic === null) return [];
  return [keyOf(REFUSAL_KEYS, answer.kind === "http" ? (answer.code ?? "") : "", answerKey(generic))];
}
