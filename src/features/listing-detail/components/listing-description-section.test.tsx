import { render, screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import vi from "@/i18n/messages/vi.json";

import { PUBLIC_LISTING } from "../lib/public-listing.test-support";
import type { ListingDetailTranslate, PublicListing } from "../types";

import { ListingDescriptionSection } from "./listing-description-section";

// The description, the selected features and the updated line of a listing page (listing-detail E07-S1 spec
// E07S1-D12, BR-2 groups 7 and 9; DP-5, U-3).
const t: ListingDetailTranslate = createTranslator({ locale: "vi", messages: vi, namespace: "ListingDetail" });

const NO_FEATURES: PublicListing["features"] = {
  furnishing: null,
  airConditioner: false,
  waterHeater: false,
  fridge: false,
  washingMachine: null,
  kitchen: null,
  balcony: false,
  elevator: false,
  motorbikeParking: false,
  carParking: false,
  internet: false,
  pets: null,
  noSharedLandlord: false,
  flexibleHours: false,
};

describe("ListingDescriptionSection", () => {
  it("listingDescriptionSection_plainTextPreLineNoLinks", () => {
    const description = "Dòng một\nhttps://example.vn www.example.vn <b>x</b>";
    const { container } = render(<ListingDescriptionSection listing={{ ...PUBLIC_LISTING, description }} t={t} />);

    expect(screen.getByRole("heading", { level: 2, name: "Mô tả" })).toBeTruthy();
    expect(container.querySelector("a")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
    const holder = Array.from(container.querySelectorAll("p")).find((element) => element.textContent === description);
    expect(holder).toBeDefined();
    expect(holder?.classList.contains("whitespace-pre-line")).toBe(true);
  });

  it("listingDescriptionSection_featuresOnlyWhenSelectedAndUpdated", () => {
    const { container, unmount } = render(<ListingDescriptionSection listing={PUBLIC_LISTING} t={t} />);

    expect(screen.getByRole("heading", { level: 2, name: "Đặc điểm" })).toBeTruthy();
    expect(Array.from(container.querySelectorAll("li"), (item) => item.textContent)).toEqual([
      "Nội thất: đầy đủ",
      "Điều hòa",
      "Tủ lạnh",
      "Internet",
    ]);
    expect(screen.getByText("Cập nhật ngày 01/12/2026")).toBeTruthy();
    unmount();

    render(<ListingDescriptionSection listing={{ ...PUBLIC_LISTING, features: NO_FEATURES }} t={t} />);
    expect(screen.queryByRole("heading", { name: "Đặc điểm" })).toBeNull();
    expect(screen.getByText("Cập nhật ngày 01/12/2026")).toBeTruthy();
  });
});
