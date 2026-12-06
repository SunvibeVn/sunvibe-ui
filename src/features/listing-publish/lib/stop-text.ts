import type { ApiResult } from "@/features/auth/client";

import type { ListingStops, ListingStopsPause, ListingStopsTakedown } from "../types";

import type { ListingKey } from "./revision-text";

type PauseReasonCode = ListingStopsPause["reasonGroup"];
type TakedownReasonCode = ListingStopsTakedown["reasonGroup"];
type ReturnStateCode = ListingStopsTakedown["stateBefore"];
type NotEligibleCode = ListingStops["reinstateNotEligibleReasons"][number];

// Codes of pausing and urgently unpublishing (listing-publish E06-S8, spec section 6, E06S8-D14) to the keys of
// `ListingPublish.stops`: every text is English (G2 D-48). `Record` over each generated union: a code without a key fails
// typecheck. A code this UI does not know reads `stops.unknown`, so it is shown and never dropped (as E06S1-P9 does).
// No text of `stops` equals a state label: the E2E tests find the header's state by its exact text.

const PAUSE_REASON_KEYS: Record<PauseReasonCode, ListingKey> = {
  OWNER_DEFERRAL: "stops.pauseReasons.OWNER_DEFERRAL",
  CONTENT_EDIT: "stops.pauseReasons.CONTENT_EDIT",
  OTHER: "stops.pauseReasons.OTHER",
};

const TAKEDOWN_REASON_KEYS: Record<TakedownReasonCode, ListingKey> = {
  SUSPECTED_FRAUD: "stops.takedownReasons.SUSPECTED_FRAUD",
  COMPLAINT: "stops.takedownReasons.COMPLAINT",
  SERIOUS_DATA_ERROR: "stops.takedownReasons.SERIOUS_DATA_ERROR",
  OWNER_URGENT_REPORT: "stops.takedownReasons.OWNER_URGENT_REPORT",
};

const RETURN_STATE_KEYS: Record<ReturnStateCode, ListingKey> = {
  UNPUBLISHED: "stops.returnTo.UNPUBLISHED",
  PUBLISHED: "stops.returnTo.PUBLISHED",
  PAUSED: "stops.returnTo.PAUSED",
};

const NOT_ELIGIBLE_KEYS: Record<NotEligibleCode, ListingKey> = {
  NOT_A_REVIEWER: "stops.notEligibleReasons.NOT_A_REVIEWER",
  AUTHOR: "stops.notEligibleReasons.AUTHOR",
  ASSIGNED_SALE: "stops.notEligibleReasons.ASSIGNED_SALE",
};

const UNKNOWN: ListingKey = "stops.unknown";

/** The key of `code` in `table`, or `stops.unknown` for a code the table does not hold (an own property only). */
function keyOf(table: Readonly<Record<string, ListingKey>>, code: string): ListingKey {
  return Object.hasOwn(table, code) ? (table[code] as ListingKey) : UNKNOWN;
}

/** A pause's group as the section and the dialog say it: "The owner asked to wait". */
export function pauseReasonKey(code: string): ListingKey {
  return keyOf(PAUSE_REASON_KEYS, code);
}

/** An urgent unpublish's safety group: "Suspected fraud". */
export function takedownReasonKey(code: string): ListingKey {
  return keyOf(TAKEDOWN_REASON_KEYS, code);
}

/** The state a reinstatement returns the listing to, as one sentence (listing-publish BR-12, E06S8-D13). */
export function returnStateKey(code: string): ListingKey {
  return keyOf(RETURN_STATE_KEYS, code);
}

/** Why the viewer may not reinstate: a read's reason, or a 403 `REVIEWER_NOT_INDEPENDENT` entry (E06S8-D12). */
export function notEligibleKey(code: string): ListingKey {
  return keyOf(NOT_ELIGIBLE_KEYS, code);
}

/** The problems a field of the two dialogs can show: the schema's codes, and `note` for the server's 400 entry. */
const ERROR_KEYS: Readonly<Record<string, ListingKey>> = {
  reasonGroup: "stops.errors.reasonGroup",
  noteRequired: "stops.errors.noteRequired",
  noteTooLong: "stops.errors.noteTooLong",
  note: "stops.errors.note",
};

/** The sentence of a field's problem, as `useFieldErrors` holds it; a code this UI does not know reads the failure. */
export function stopErrorKey(code: string): ListingKey {
  return Object.hasOwn(ERROR_KEYS, code) ? (ERROR_KEYS[code] as ListingKey) : "stops.answers.failed";
}

/**
 * A refused command's sentence (spec section 6), whether the page reads again, and whether the dialog keeps what was
 * typed so it can be sent again: read by status, `code` and the entries' fields, never by message (ADR-010).
 */
export type StopAnswer = { sentenceKey: ListingKey; reread: boolean; keepValues: boolean };

const FAILED: StopAnswer = { sentenceKey: "stops.answers.failed", reread: false, keepValues: true };
const CONCURRENT: StopAnswer = { sentenceKey: "stops.answers.concurrent", reread: true, keepValues: true };

/** The 409 codes of the four commands (spec section 4) and their answers; another 409 code is a failure. */
const CONFLICTS: Readonly<Record<string, StopAnswer>> = {
  CONCURRENT_MODIFICATION: CONCURRENT,
  LISTING_STATE_CONFLICT: { sentenceKey: "stops.answers.stateConflict", reread: true, keepValues: false },
  LISTING_ARCHIVED: { sentenceKey: "stops.answers.archived", reread: false, keepValues: false },
};

/**
 * The answer of a refusal that is not a field's problem: 403 "You may not do this."; 404 a re-read; 409
 * `CONCURRENT_MODIFICATION` (and a 400 whose entry is the data version) "changed meanwhile", the values kept and a
 * re-read, so the next send carries the new data version; 409 `LISTING_STATE_CONFLICT` and a re-read; 409
 * `LISTING_ARCHIVED`; anything else "Something went wrong. Try again." with the values kept.
 */
export function stopAnswer(result: Exclude<ApiResult<unknown>, { ok: true }>): StopAnswer {
  if (result.kind !== "http") return FAILED;
  switch (result.status) {
    case 400:
      return result.fieldErrors.some((entry) => entry.field === "dataVersion") ? CONCURRENT : FAILED;
    case 403:
      return { sentenceKey: "stops.answers.forbidden", reread: false, keepValues: false };
    case 404:
      return { sentenceKey: "stops.answers.notFound", reread: true, keepValues: false };
    case 409: {
      const code = result.code ?? "";
      return Object.hasOwn(CONFLICTS, code) ? (CONFLICTS[code] as StopAnswer) : FAILED;
    }
    default:
      return FAILED;
  }
}
