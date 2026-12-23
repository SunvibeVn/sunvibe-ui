import { describe, expect, it } from "vitest";

import en from "@/i18n/messages/en.json";

import type { ListingHistoryItem } from "../types";
import { historyActionKey } from "./listing-history-text";

/**
 * Every value of the contract's `action` enum, in the contract's order. A `Record` over the generated union: a value
 * added to or taken from the contract fails typecheck here.
 */
const CONTRACT_ACTIONS: Record<ListingHistoryItem["action"], true> = {
  CREATED: true,
  REVISION_STARTED: true,
  REVISION_SAVED: true,
  TERMS_CAPTURED: true,
  REVISION_SUBMITTED: true,
  REVISION_WITHDRAWN: true,
  FRESHNESS_RECORDED: true,
  REVISION_APPROVED: true,
  REVISION_RETURNED: true,
  REVISION_REJECTED: true,
  APPROVAL_CANCELLED: true,
  REVISION_COPIED: true,
  REVISION_PUT_LIVE: true,
  REVISION_PUT_LIVE_ON_APPROVAL: true,
  REVISION_PUT_LIVE_ON_CONFIRMATION: true,
  REVISION_REPLACED: true,
  LISTING_PAUSED: true,
  LISTING_RESUMED: true,
  LISTING_TAKEN_DOWN: true,
  LISTING_REINSTATED: true,
  REVISION_PUT_LIVE_ON_RESUME: true,
  REVISION_PUT_LIVE_ON_REINSTATEMENT: true,
  LISTING_ARCHIVED: true,
  REVISION_CANCELLED_ON_ARCHIVE: true,
  TAKEDOWN_MARKS_HANDLED: true,
  PHOTO_ADDED: true,
  PHOTO_REMOVED: true,
  PHOTOS_ARRANGED: true,
};
const ACTIONS = Object.keys(CONTRACT_ACTIONS);

/** The text at a dotted path below `ListingPublish`, or undefined when there is none. */
function textAt(key: string): unknown {
  return key.split(".").reduce<unknown>((node, part) => {
    if (typeof node !== "object" || node === null || !Object.hasOwn(node, part)) return undefined;
    return (node as Record<string, unknown>)[part];
  }, en.ListingPublish);
}

describe("history action texts (listing-publish E06-S16a, spec section 6, E06S16a-D13, UT-5)", () => {
  it("listingHistoryText_everyContractAction_hasLabel: each value of the contract's action enum has its own key and the label of spec section 6", () => {
    expect(ACTIONS.map(historyActionKey)).toEqual(ACTIONS.map((code) => `history.actions.${code}`));
    expect(ACTIONS.map((code) => textAt(historyActionKey(code)))).toEqual([
      "Listing created",
      "Draft started",
      "Draft saved",
      "Rental terms captured",
      "Submitted for review",
      "Withdrawn from review",
      "Freshness recorded",
      "Revision approved",
      "Returned for changes",
      "Revision rejected",
      "Approval cancelled",
      "Copied into a new draft",
      "Revision put live",
      "Put live on approval",
      "Put live on confirmation",
      "Revision replaced",
      "Listing paused",
      "Listing resumed",
      "Listing urgently unpublished",
      "Listing reinstated",
      "Put live on resume",
      "Put live on reinstatement",
      "Listing archived",
      "Cancelled by the archive",
      "Takedown marks handled",
      "Photo added",
      "Photo removed",
      "Photo order and cover set",
    ]);
  });

  it("listingHistoryText_unknownAction_otherEvent: an action the client does not know reads \"Other event\", never its code", () => {
    for (const code of ["NEW_ACTION", "created", "", "OTHER", "toString", "__proto__"]) {
      expect(historyActionKey(code)).toBe("history.actions.OTHER");
    }
    expect(textAt("history.actions.OTHER")).toBe("Other event");
  });

  it("listingHistoryText_actionLabels_neverAStateOrStatusLabel: no action label equals a listing state or a revision status label", () => {
    const stateOrStatus = new Set<string>([
      ...Object.values(en.ListingPublish.states),
      ...Object.values(en.ListingPublish.revisionStatuses),
    ]);
    const clashes = Object.values(en.ListingPublish.history.actions).filter((label) => stateOrStatus.has(label));

    expect(clashes).toEqual([]);
  });
});
