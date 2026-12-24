import { describe, expect, it } from "vitest";

import { listingPath } from "@/features/listing-detail";

import type { PlaceCatalog, PublicListingCard } from "../types";

import { listingCardModel } from "./listing-card-model";
import { PUBLIC_LISTING_CARD } from "./public-listing-card.test-support";
import { DA_NANG, HAI_CHAU, HOA_VANG, s, t } from "./search-place.test-support";

// One card of both lists (listing-search E07-S9 spec 3.8; US-7, BR-7; E07S9-D12, D13; S9-AC-57, S9-AC-58): the
// address, the code, the title, the place, the figures that are there, the living conditions chosen in BR-7's order,
// and the rent in all its digits. Nothing of the fees, the date or the type.
const CATALOG: PlaceCatalog = { provinces: [DA_NANG], wardsByProvince: new Map([["48", [HAI_CHAU, HOA_VANG]]]) };

const EVERY_CONDITION: PublicListingCard = { ...PUBLIC_LISTING_CARD, noSharedLandlord: true, flexibleHours: true, petsAllowed: true };

describe("listingCardModel", () => {
  it("listingCardModel_texts_inBr7Order", () => {
    expect(listingCardModel(EVERY_CONDITION, CATALOG, s, t)).toEqual({
      href: listingPath(PUBLIC_LISTING_CARD),
      code: "TD-2222-2222",
      title: "Căn hộ gần sông Hàn, ban công rộng",
      place: "Hải Châu",
      figures: [
        { icon: "area", text: "65 m²" },
        { icon: "bed", text: "2 phòng ngủ" },
        { icon: "bath", text: "1 phòng tắm" },
      ],
      conditions: ["Không chung chủ", "Giờ giấc tự do", "Cho phép thú cưng"],
      rent: "8,000,000",
    });
    expect(listingPath(PUBLIC_LISTING_CARD)).toBe("/properties/can-ho-chung-cu-2-phong-ngu-phuong-hai-chau-td-2222-2222");

    // An area with a decimal part, a recorded 0 as a value, and the rent's every digit.
    const other = listingCardModel(
      { ...PUBLIC_LISTING_CARD, areaSqm: 32.5, bathrooms: 0, monthlyRent: { amount: 7_500_000, currency: "VND", unit: "MONTH" } },
      CATALOG,
      s,
      t,
    );
    expect(other.figures).toEqual([
      { icon: "area", text: "32,5 m²" },
      { icon: "bed", text: "2 phòng ngủ" },
      { icon: "bath", text: "0 phòng tắm" },
    ]);
    expect(other.rent).toBe("7,500,000");

    // A figure that is missing is left out.
    const missing = (field: "areaSqm" | "bedrooms" | "bathrooms") =>
      listingCardModel({ ...PUBLIC_LISTING_CARD, [field]: null } as unknown as PublicListingCard, CATALOG, s, t).figures.map(
        ({ icon }) => icon,
      );
    expect(missing("areaSqm")).toEqual(["bed", "bath"]);
    expect(missing("bedrooms")).toEqual(["area", "bath"]);
    expect(missing("bathrooms")).toEqual(["area", "bed"]);

    // The conditions in BR-7's order, only those chosen; a boolean that is missing reads as not chosen.
    const conditions = (card: Partial<PublicListingCard>) =>
      listingCardModel({ ...PUBLIC_LISTING_CARD, ...card } as PublicListingCard, CATALOG, s, t).conditions;
    expect(conditions({})).toEqual([]);
    expect(conditions({ petsAllowed: true, noSharedLandlord: true })).toEqual(["Không chung chủ", "Cho phép thú cưng"]);
    expect(conditions({ flexibleHours: true })).toEqual(["Giờ giấc tự do"]);
    expect(conditions({ noSharedLandlord: undefined, flexibleHours: undefined, petsAllowed: undefined })).toEqual([]);
  });

  it("listingCardModel_noPlace_placeNull", () => {
    const card = { ...PUBLIC_LISTING_CARD, wardName: null, wardType: null, provinceName: null };

    expect(listingCardModel(card, CATALOG, s, t).place).toBeNull();
  });

  it("listingCardModel_noFeeDateOrType", () => {
    const text = JSON.stringify(listingCardModel(EVERY_CONDITION, CATALOG, s, t));

    for (const absent of ["phí", "Tiền điện", "3.500", "03/12/2026", "2026-12-03", "Căn hộ chung cư", "APARTMENT", "₫"]) {
      expect(text, absent).not.toContain(absent);
    }
  });
});
