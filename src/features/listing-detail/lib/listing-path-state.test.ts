import { describe, expect, it } from "vitest";

import { canonicalSegment, listingPath, parseListingSegment } from "./listing-path-state";
import { PUBLIC_LISTING } from "./public-listing.test-support";

// The address of a listing page (listing-detail E07-S1 spec E07S1-D11 (2) and (4), DP-19, U-8).
describe("listing path state", () => {
  it("listingPathState_parse_codeTakenFromTheEnd", () => {
    for (const segment of [
      "can-ho-td-7k3m-q9tx",
      "td-7k3m-q9tx",
      "TD-7K3M-Q9TX",
      "x-Td-7k3M-q9tx",
      "căn-hộ-td-7k3m-q9tx",
      "c%C4%83n-h%E1%BB%99-td-7k3m-q9tx",
    ]) {
      expect(parseListingSegment(segment), segment).toBe("TD-7K3M-Q9TX");
    }
  });

  it("listingPathState_parse_malformedIsNull", () => {
    for (const segment of [
      "placeholder",
      "",
      "can-ho",
      "xtd-7k3m-q9tx",
      "td-7k3m-q9t",
      "can-ho-td-7k3m-q9tx-them",
      "td-7i3m-q9tx",
      "td-7k3m-q0tx",
      "td-1k3m-q9tx",
      "td-7k3m_q9tx",
    ]) {
      expect(parseListingSegment(segment), segment).toBeNull();
    }
  });

  it("listingPathState_canonical_wordsThenLowerCaseCode", () => {
    const listing = { ...PUBLIC_LISTING, code: "TD-7K3M-Q9TX", urlWords: "can-ho-chung-cu-2-phong-ngu-phuong-hai-chau" };

    expect(canonicalSegment(listing)).toBe("can-ho-chung-cu-2-phong-ngu-phuong-hai-chau-td-7k3m-q9tx");
    expect(listingPath(listing)).toBe("/properties/can-ho-chung-cu-2-phong-ngu-phuong-hai-chau-td-7k3m-q9tx");
    expect(canonicalSegment({ ...listing, urlWords: "" })).toBe("td-7k3m-q9tx");
  });
});
