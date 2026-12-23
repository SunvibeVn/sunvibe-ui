import type { ListingListItem } from "../types";

type ListingReasonCode = ListingListItem["reasons"][number];

/**
 * Why a row is not shown, relative to the `ListingPublish` namespace of en.json (spec section 6). A reason this UI does
 * not know reads "Another reason", so it is shown and never dropped (E06S1-P9).
 */
export type ListingReasonKey = `list.reasons.${ListingReasonCode | "OTHER"}`;

// `Record` over the generated union: a reason without a key fails typecheck.
const REASON_KEYS: Record<ListingReasonCode, ListingReasonKey> = {
  LISTING_STATE: "list.reasons.LISTING_STATE",
  ADVERTISING_RIGHT: "list.reasons.ADVERTISING_RIGHT",
  TERMS_NOT_IN_EFFECT: "list.reasons.TERMS_NOT_IN_EFFECT",
  UNIT_NOT_AVAILABLE: "list.reasons.UNIT_NOT_AVAILABLE",
  FRESHNESS: "list.reasons.FRESHNESS",
};

/** The key of a reason's text; "Another reason" for a reason this UI does not know (an own property only). */
export function listingReasonKey(code: string): ListingReasonKey {
  return Object.hasOwn(REASON_KEYS, code) ? REASON_KEYS[code as ListingReasonCode] : "list.reasons.OTHER";
}
