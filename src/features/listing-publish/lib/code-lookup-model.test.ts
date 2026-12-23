import { describe, expect, it } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { ListingCodeLookup, ListingCodeLookupListing } from "../types";

import { codeLookupOutcome, type CodeLookupOutcome } from "./code-lookup-model";
import { listingRowLines } from "./listing-list-model";

/** A Published apartment that is shown, placed in a ward of Da Nang, with its current Sale. */
const LISTING: ListingCodeLookupListing = {
  listingId: "01JG000000000000000000000A",
  code: "TD-7K3M-Q9TX",
  propertyType: "APARTMENT",
  wardName: "Hải Châu",
  wardType: "WARD",
  provinceName: "Thành phố Đà Nẵng",
  state: "PUBLISHED",
  visible: true,
  conditionsRead: true,
  reasons: [],
  reasonGroups: [],
  assignedSaleName: "A. Sale",
  assignedToViewer: false,
};

const listing = (over: Partial<ListingCodeLookupListing> = {}): ListingCodeLookupListing => ({ ...LISTING, ...over });

const answered = (data: ListingCodeLookup): ApiResult<ListingCodeLookup> => ({ ok: true, status: 200, replayed: false, data });
const found = (over: Partial<ListingCodeLookupListing> = {}) => answered({ outcome: "FOUND", listing: listing(over) });
const NO_MATCH = answered({ outcome: "NO_MATCH", listing: null });
const OWNER_REQUEST = answered({ outcome: "OWNER_REQUEST_CODE", listing: null });

/** Every failure of a lookup: the http answers of the contract, the network, and the two session answers. */
const FAILURES: ApiResult<ListingCodeLookup>[] = [
  { ok: false, kind: "http", status: 400, code: "VALIDATION_FAILED", fieldErrors: [{ field: "code", message: "x" }] },
  { ok: false, kind: "http", status: 403, code: "FORBIDDEN", fieldErrors: [] },
  { ok: false, kind: "http", status: 500, code: "INTERNAL_ERROR", fieldErrors: [] },
  { ok: false, kind: "network" },
  { ok: false, kind: "signed-out" },
  { ok: false, kind: "unavailable" },
];

/** The found part of an outcome, or a failed test. */
function foundOf(outcome: CodeLookupOutcome) {
  if (outcome.kind !== "found") throw new Error(`expected found, got ${outcome.kind}`);
  return outcome.found;
}

describe("code lookup model (listing-detail E07-S15b, spec sections 2.3 to 2.5, E07S15b-D14 to D16, D23, UT-2)", () => {
  it("codeLookupModel_outcomes_kindFromApi: FOUND, NO_MATCH and OWNER_REQUEST_CODE give found, noMatch and ownerRequest", () => {
    expect([found(), NO_MATCH, OWNER_REQUEST].map((result) => codeLookupOutcome(result).kind)).toEqual([
      "found",
      "noMatch",
      "ownerRequest",
    ]);
    expect(codeLookupOutcome(NO_MATCH)).toEqual({ kind: "noMatch", callerLine: "channelLine" });
    expect(codeLookupOutcome(OWNER_REQUEST)).toEqual({ kind: "ownerRequest" });
  });

  it("codeLookupModel_failures_failedOrHidden: 400, 403, 500 and the network give failed, a session answer gives hidden, and no failure reads as a miss", () => {
    expect(FAILURES.map((result) => codeLookupOutcome(result))).toEqual([
      { kind: "failed" },
      { kind: "failed" },
      { kind: "failed" },
      { kind: "failed" },
      { kind: "hidden" },
      { kind: "hidden" },
    ]);
    // An answer that breaks the contract (FOUND without its listing) is a failure too, never a miss.
    expect(codeLookupOutcome(answered({ outcome: "FOUND", listing: null }))).toEqual({ kind: "failed" });
  });

  it("codeLookupModel_found_rowLinesHrefsPlaceAndKeys: the list row's lines, the two links, the place with its kind, and the keys of the result", () => {
    expect(foundOf(codeLookupOutcome(found()))).toEqual({
      listingId: LISTING.listingId,
      code: "TD-7K3M-Q9TX",
      href: `/workspace/listings/${LISTING.listingId}`,
      historyHref: `/workspace/listings/${LISTING.listingId}#history`,
      typeKey: "revision.unit.assetTypes.APARTMENT",
      place: { ward: "Hải Châu", kindKey: "codeLookup.wardTypes.WARD", province: "Thành phố Đà Nẵng" },
      stateKey: "states.PUBLISHED",
      shownKey: "list.shown",
      lines: [],
      saleName: "A. Sale",
      assignedToViewer: false,
    });

    // The lines under "Not shown" are the list row's (E07S15b-D4, listing-publish BR-11).
    const advertising = listing({ visible: false, reasons: ["ADVERTISING_RIGHT"], reasonGroups: ["NOT_STARTED", "OWNER"] });
    const unreadable = listing({ state: "PAUSED", visible: false, reasons: ["LISTING_STATE"], conditionsRead: false });
    const advertisingFound = foundOf(codeLookupOutcome(answered({ outcome: "FOUND", listing: advertising })));
    const unreadableFound = foundOf(codeLookupOutcome(answered({ outcome: "FOUND", listing: unreadable })));
    expect(advertisingFound.lines).toEqual(listingRowLines(advertising));
    expect(advertisingFound.lines).toEqual([
      { kind: "reason", key: "list.reasons.ADVERTISING_RIGHT", groupKeys: ["reasons.NOT_STARTED", "reasons.OWNER"] },
    ]);
    expect(advertisingFound.shownKey).toBe("list.notShown");
    expect(unreadableFound.lines).toEqual(listingRowLines(unreadable));
    expect(unreadableFound.lines).toEqual([
      { kind: "reason", key: "list.reasons.LISTING_STATE", groupKeys: [] },
      { kind: "sentence", key: "list.conditionsUnread" },
    ]);
    expect(unreadableFound.stateKey).toBe("states.PAUSED");

    // The ward kind in English (E07S15b-D23); an unknown kind reads "Another kind"; no ward reads nothing.
    const placeOf = (over: Partial<ListingCodeLookupListing>) => foundOf(codeLookupOutcome(found(over))).place;
    expect(placeOf({ wardType: "COMMUNE" })?.kindKey).toBe("codeLookup.wardTypes.COMMUNE");
    expect(placeOf({ wardType: "SPECIAL_ZONE" })?.kindKey).toBe("codeLookup.wardTypes.SPECIAL_ZONE");
    expect(placeOf({ wardType: "HAMLET" as ListingCodeLookupListing["wardType"] })?.kindKey).toBe("codeLookup.wardTypes.OTHER");
    expect(placeOf({ wardName: null, wardType: null, provinceName: null })).toBeNull();

    // The type: its English label's key, or none.
    expect(foundOf(codeLookupOutcome(found({ propertyType: null }))).typeKey).toBeNull();

    // The Sale: the name and whether the caller is that Sale; or no name.
    const own = foundOf(codeLookupOutcome(found({ assignedToViewer: true })));
    expect([own.saleName, own.assignedToViewer]).toEqual(["A. Sale", true]);
    expect(foundOf(codeLookupOutcome(found({ assignedSaleName: null }))).saleName).toBeNull();
  });

  it("codeLookupModel_callerLine_perCase: readBack only for a found listing that is shown; channelLine for every other found listing and for no match; none for the owner request and a failure", () => {
    expect(codeLookupOutcome(found())).toMatchObject({ kind: "found", callerLine: "readBack" });

    const states: ListingCodeLookupListing["state"][] = ["UNPUBLISHED", "PUBLISHED", "PAUSED", "URGENTLY_UNPUBLISHED", "ARCHIVED"];
    for (const state of states) {
      const reasons: ListingCodeLookupListing["reasons"] = state === "PUBLISHED" ? ["FRESHNESS"] : ["LISTING_STATE"];
      expect(codeLookupOutcome(found({ state, visible: false, reasons }))).toMatchObject({
        kind: "found",
        callerLine: "channelLine",
      });
    }
    expect(codeLookupOutcome(NO_MATCH)).toMatchObject({ kind: "noMatch", callerLine: "channelLine" });

    for (const result of [OWNER_REQUEST, ...FAILURES]) {
      expect(codeLookupOutcome(result)).not.toHaveProperty("callerLine");
    }
  });
});
