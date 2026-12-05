import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import vi from "@/i18n/messages/vi.json";

import type { ListingDetailTranslate } from "../types";

import { listingMetadata } from "./listing-metadata-model";
import { PUBLIC_LISTING } from "./public-listing.test-support";

// The head of a listing page (listing-detail E07-S1 spec E07S1-D13, BR-8; DP-21, U-9).
const t: ListingDetailTranslate = createTranslator({ locale: "vi", messages: vi, namespace: "ListingDetail" });

describe("listingMetadata", () => {
  it("listingMetadataModel_title_theListingTitleOnly", () => {
    const { title } = listingMetadata(PUBLIC_LISTING, t);

    expect(title).toBe("Căn hộ gần sông Hàn, ban công rộng");
    expect(title).not.toMatch(/₫|8\.000\.000/);
  });

  it("listingMetadataModel_description_br8Sentence", () => {
    expect(listingMetadata(PUBLIC_LISTING, t).description).toBe(
      "Căn hộ chung cư, 2 phòng ngủ, 65 m², cho thuê dài hạn tại Phường Hải Châu, Đà Nẵng. Giá 8.000.000 ₫/tháng, có phí bắt buộc khác.",
    );
  });

  it("listingMetadataModel_description_partsWithoutValueDropped", () => {
    const bare = {
      ...PUBLIC_LISTING,
      propertyType: null,
      provinceCode: null,
      provinceName: null,
      wardCode: null,
      wardName: null,
      wardType: null,
      terms: { ...PUBLIC_LISTING.terms, mandatoryFees: [] },
    };

    expect(listingMetadata(bare, t).description).toBe(
      "2 phòng ngủ, 65 m², cho thuê dài hạn. Giá 8.000.000 ₫/tháng, không có phí bắt buộc khác.",
    );
  });

  it("listingMetadataModel_canonicalPath", () => {
    expect(listingMetadata(PUBLIC_LISTING, t).canonicalPath).toBe(
      "/properties/can-ho-chung-cu-2-phong-ngu-phuong-hai-chau-td-2222-2222",
    );
  });
});
