import { describe, expect, it } from "vitest";

import {
  hasListingFilter,
  parseListingListFilters,
  serializeListingListFilters,
  toListingListQuery,
  withListingFilter,
  type ListingListFilters,
} from "./listing-list-state";

const CURSOR = "01JG000000000000000000000C";

const ALL_SET: ListingListFilters = {
  state: "PAUSED",
  visible: false,
  reason: "FRESHNESS",
  reconfirmationDue: true,
  takedownMarked: false,
  agreementEndFrom: "2027-01-01",
  agreementEndTo: "2027-12-31",
};

const read = (query: string) => parseListingListFilters(new URLSearchParams(query));

describe("listing list state (listing-publish E06-S16a, spec section 6, E06S16a-D5, D11, UT-1)", () => {
  it("listingListState_fromAddress_everyParameterUnknownDropped: the seven filters are read from the address; a value the page does not know is dropped, never kept", () => {
    expect(
      read(
        "state=PAUSED&visible=false&reason=FRESHNESS&reconfirmationDue=true&takedownMarked=false&agreementEndFrom=2027-01-01&agreementEndTo=2027-12-31",
      ),
    ).toEqual(ALL_SET);
    expect(read("visible=true&reconfirmationDue=false&takedownMarked=true")).toEqual({
      visible: true,
      reconfirmationDue: false,
      takedownMarked: true,
    });
    for (const reason of ["LISTING_STATE", "ADVERTISING_RIGHT", "TERMS_NOT_IN_EFFECT", "UNIT_NOT_AVAILABLE", "FRESHNESS"]) {
      expect(read(`reason=${reason}`)).toEqual({ reason });
    }
    for (const state of ["UNPUBLISHED", "PUBLISHED", "PAUSED", "URGENTLY_UNPUBLISHED", "ARCHIVED"]) {
      expect(read(`state=${state}`)).toEqual({ state });
    }

    expect(read("")).toEqual({});
    expect(
      read(
        "state=paused&visible=yes&reason=OTHER&reconfirmationDue=1&takedownMarked=TRUE&agreementEndFrom=tomorrow&agreementEndTo=&cursor=" +
          CURSOR,
      ),
    ).toEqual({});
    expect(read("state=PAUSED%20&reason=toString&visible=&state2=PAUSED&page=2")).toEqual({});
    expect(read("state=__proto__&reason=__proto__")).toEqual({});
  });

  it("listingListState_impossibleDates_dropped: a date that is not a real YYYY-MM-DD day is dropped from each date filter", () => {
    for (const bad of ["2026-02-30", "31-12-2026", "2026-13-01", "2026-12-1", "12/31/26", "2026-12-31T00:00:00Z"]) {
      expect(read(`agreementEndFrom=${encodeURIComponent(bad)}`)).toEqual({});
      expect(read(`agreementEndTo=${encodeURIComponent(bad)}`)).toEqual({});
    }
    expect(read("agreementEndFrom=2028-02-29&agreementEndTo=2026-02-28")).toEqual({
      agreementEndFrom: "2028-02-29",
      agreementEndTo: "2026-02-28",
    });
  });

  it("listingListState_toAddressAndQuery_onlySetFilters: the address and the API query hold only the set filters; the cursor goes to the query only", () => {
    expect(serializeListingListFilters({})).toBe("");
    expect(serializeListingListFilters({ reconfirmationDue: false })).toBe("reconfirmationDue=false");
    expect(serializeListingListFilters(ALL_SET)).toBe(
      "state=PAUSED&visible=false&reason=FRESHNESS&reconfirmationDue=true&takedownMarked=false&agreementEndFrom=2027-01-01&agreementEndTo=2027-12-31",
    );
    expect(read(serializeListingListFilters(ALL_SET))).toEqual(ALL_SET);

    expect(toListingListQuery({}, null)).toStrictEqual({});
    expect(toListingListQuery({ visible: true }, CURSOR)).toStrictEqual({ visible: true, cursor: CURSOR });
    expect(toListingListQuery(ALL_SET, null)).toStrictEqual(ALL_SET);

    expect(hasListingFilter({})).toBe(false);
    expect(hasListingFilter({ takedownMarked: false })).toBe(true);
    expect(hasListingFilter({ agreementEndTo: "2027-12-31" })).toBe(true);
  });

  it("listingListState_changeOne_keepsOthers: a change sets or clears one filter and keeps every other", () => {
    expect(withListingFilter(ALL_SET, { reason: "LISTING_STATE" })).toStrictEqual({ ...ALL_SET, reason: "LISTING_STATE" });
    expect(withListingFilter(ALL_SET, { reconfirmationDue: false })).toStrictEqual({ ...ALL_SET, reconfirmationDue: false });
    expect(withListingFilter(ALL_SET, { agreementEndFrom: "2027-06-01" })).toStrictEqual({
      ...ALL_SET,
      agreementEndFrom: "2027-06-01",
    });

    const withoutState = withListingFilter(ALL_SET, { state: null });
    expect(withoutState).toStrictEqual({
      visible: false,
      reason: "FRESHNESS",
      reconfirmationDue: true,
      takedownMarked: false,
      agreementEndFrom: "2027-01-01",
      agreementEndTo: "2027-12-31",
    });
    expect(withListingFilter({ state: "ARCHIVED" }, { visible: true })).toStrictEqual({ state: "ARCHIVED", visible: true });
    expect(withListingFilter({ state: "ARCHIVED", agreementEndTo: "2027-12-31" }, { agreementEndTo: null })).toStrictEqual({
      state: "ARCHIVED",
    });
  });
});
