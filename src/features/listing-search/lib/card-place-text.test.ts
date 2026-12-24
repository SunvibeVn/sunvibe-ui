import { describe, expect, it } from "vitest";

import type { PlaceCatalog, PublicListingCard } from "../types";

import { cardPlace } from "./card-place-text";
import { PUBLIC_LISTING_CARD } from "./public-listing-card.test-support";
import { DA_NANG, HAI_CHAU, HA_NOI, HOA_VANG, HOA_VANG_WARD, SON_TRA, t } from "./search-place.test-support";

// The place of a card (listing-search E07-S9 spec 3.8 point 2; BR-7; E07S9-D12, P6; S9-AC-60): the ward's name, the
// province once the catalog holds two, the kind first when two units of the province share the name, the name alone
// for a province the catalog does not hold, and nothing without a place. The capitals are CSS: the text keeps its case.
const ONE: PlaceCatalog = { provinces: [DA_NANG], wardsByProvince: new Map([["48", [HAI_CHAU, SON_TRA, HOA_VANG, HOA_VANG_WARD]]]) };
const TWO: PlaceCatalog = {
  provinces: [DA_NANG, HA_NOI],
  wardsByProvince: new Map([
    ["48", [HAI_CHAU, SON_TRA, HOA_VANG, HOA_VANG_WARD]],
    ["01", [{ code: "00004", name: "Ba Đình", type: "WARD" }]],
  ]),
};

const at = (wardName: string | null, wardType: PublicListingCard["wardType"], provinceName: string | null): PublicListingCard => ({
  ...PUBLIC_LISTING_CARD,
  wardName,
  wardType,
  provinceName,
});

describe("cardPlace", () => {
  it("cardPlace_eachCase", () => {
    const cases: Array<[string, PublicListingCard, PlaceCatalog, string | null]> = [
      ["one province: the ward's name", at("Hải Châu", "WARD", "Đà Nẵng"), ONE, "Hải Châu"],
      ["two provinces: the province follows", at("Hải Châu", "WARD", "Đà Nẵng"), TWO, "Hải Châu, Đà Nẵng"],
      ["two units of one name: the kind first", at("Hòa Vang", "COMMUNE", "Đà Nẵng"), ONE, "Xã Hòa Vang"],
      ["the other unit of that name", at("Hòa Vang", "WARD", "Đà Nẵng"), ONE, "Phường Hòa Vang"],
      ["both, with two provinces", at("Hòa Vang", "COMMUNE", "Đà Nẵng"), TWO, "Xã Hòa Vang, Đà Nẵng"],
      ["a province the catalog does not hold: the name alone", at("Ba Đình", "WARD", "Hà Nội"), ONE, "Ba Đình"],
      ["the same with two other provinces", at("Liên Chiểu", "WARD", "Huế"), TWO, "Liên Chiểu"],
      ["a ward the province's list does not hold", at("Thanh Khê", "WARD", "Đà Nẵng"), ONE, "Thanh Khê"],
      ["no place", at(null, null, null), ONE, null],
      ["no place, two provinces", at(null, null, null), TWO, null],
    ];
    for (const [name, card, catalog, place] of cases) expect(cardPlace(card, catalog, t), name).toBe(place);
  });
});
