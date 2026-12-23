import type { ListingHistoryItem } from "../types";

type HistoryActionCode = ListingHistoryItem["action"];

/**
 * An event's label, relative to the `ListingPublish` namespace of en.json (spec section 6; E06S16a-D13: none equals a
 * state or revision status label). An action this UI does not know reads "Other event", so it is shown and never dropped.
 */
export type HistoryActionKey = `history.actions.${HistoryActionCode | "OTHER"}`;

// `Record` over the generated union: an action without a key fails typecheck.
const ACTION_KEYS: Record<HistoryActionCode, HistoryActionKey> = {
  CREATED: "history.actions.CREATED",
  REVISION_STARTED: "history.actions.REVISION_STARTED",
  REVISION_SAVED: "history.actions.REVISION_SAVED",
  TERMS_CAPTURED: "history.actions.TERMS_CAPTURED",
  REVISION_SUBMITTED: "history.actions.REVISION_SUBMITTED",
  REVISION_WITHDRAWN: "history.actions.REVISION_WITHDRAWN",
  FRESHNESS_RECORDED: "history.actions.FRESHNESS_RECORDED",
  REVISION_APPROVED: "history.actions.REVISION_APPROVED",
  REVISION_RETURNED: "history.actions.REVISION_RETURNED",
  REVISION_REJECTED: "history.actions.REVISION_REJECTED",
  APPROVAL_CANCELLED: "history.actions.APPROVAL_CANCELLED",
  REVISION_COPIED: "history.actions.REVISION_COPIED",
  REVISION_PUT_LIVE: "history.actions.REVISION_PUT_LIVE",
  REVISION_PUT_LIVE_ON_APPROVAL: "history.actions.REVISION_PUT_LIVE_ON_APPROVAL",
  REVISION_PUT_LIVE_ON_CONFIRMATION: "history.actions.REVISION_PUT_LIVE_ON_CONFIRMATION",
  REVISION_REPLACED: "history.actions.REVISION_REPLACED",
  LISTING_PAUSED: "history.actions.LISTING_PAUSED",
  LISTING_RESUMED: "history.actions.LISTING_RESUMED",
  LISTING_TAKEN_DOWN: "history.actions.LISTING_TAKEN_DOWN",
  LISTING_REINSTATED: "history.actions.LISTING_REINSTATED",
  REVISION_PUT_LIVE_ON_RESUME: "history.actions.REVISION_PUT_LIVE_ON_RESUME",
  REVISION_PUT_LIVE_ON_REINSTATEMENT: "history.actions.REVISION_PUT_LIVE_ON_REINSTATEMENT",
  LISTING_ARCHIVED: "history.actions.LISTING_ARCHIVED",
  REVISION_CANCELLED_ON_ARCHIVE: "history.actions.REVISION_CANCELLED_ON_ARCHIVE",
  TAKEDOWN_MARKS_HANDLED: "history.actions.TAKEDOWN_MARKS_HANDLED",
  PHOTO_ADDED: "history.actions.PHOTO_ADDED",
  PHOTO_REMOVED: "history.actions.PHOTO_REMOVED",
  PHOTOS_ARRANGED: "history.actions.PHOTOS_ARRANGED",
};

/** The key of an event's label; "Other event" for an action this UI does not know (an own property only). */
export function historyActionKey(code: string): HistoryActionKey {
  return Object.hasOwn(ACTION_KEYS, code) ? ACTION_KEYS[code as HistoryActionCode] : "history.actions.OTHER";
}
