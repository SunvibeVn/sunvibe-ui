import { describe, expect, it } from "vitest";

import en from "@/i18n/messages/en.json";

import { listingReasonKey } from "./listing-list-text";

const REASONS = ["LISTING_STATE", "ADVERTISING_RIGHT", "TERMS_NOT_IN_EFFECT", "UNIT_NOT_AVAILABLE", "FRESHNESS"];

/** The text at a dotted path below `ListingPublish`, or undefined when there is none. */
function textAt(key: string): unknown {
  return key.split(".").reduce<unknown>((node, part) => {
    if (typeof node !== "object" || node === null || !Object.hasOwn(node, part)) return undefined;
    return (node as Record<string, unknown>)[part];
  }, en.ListingPublish);
}

describe("list reason texts (listing-publish E06-S16a, spec section 6)", () => {
  it("listingListText_reasons_keysInEnJson: each reason of the contract has its key and the text of spec section 6; one the client does not know reads its fallback", () => {
    expect(REASONS.map(listingReasonKey)).toEqual(REASONS.map((code) => `list.reasons.${code}`));
    expect(REASONS.map((code) => textAt(listingReasonKey(code)))).toEqual([
      "Listing state",
      "Advertising right",
      "Rental terms changed",
      "Unit not available",
      "Freshness",
    ]);
    for (const code of ["NEW_REASON", "freshness", "", "toString", "__proto__"]) {
      expect(listingReasonKey(code)).toBe("list.reasons.OTHER");
    }
    expect(textAt("list.reasons.OTHER")).toBe("Another reason");
  });
});
