import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import type { ListingDetailTranslate } from "@/features/listing-detail";
import vi from "@/i18n/messages/vi.json";

import type { ListingSearchTranslate, PublicProvince, PublicWard } from "../types";

import { chipRemoveLabel, orderName, searchTitle, wardText } from "./search-text";

// The texts of the search page (listing-search E07-S8 spec 3.4, 6.2; BR-4, BR-8): the main title in its three forms,
// the ward with its kind as the cards write it, the order names and the chips' accessible names.
const t: ListingDetailTranslate = createTranslator({ locale: "vi", messages: vi, namespace: "ListingDetail" });
const s: ListingSearchTranslate = createTranslator({ locale: "vi", messages: vi, namespace: "ListingSearch" });

const DA_NANG: PublicProvince = { code: "48", name: "Đà Nẵng" };
const HAI_CHAU: PublicWard = { code: "20194", name: "Hải Châu", type: "WARD" };
const HOA_VANG: PublicWard = { code: "20333", name: "Hòa Vang", type: "COMMUNE" };

describe("search-text", () => {
  it("searchTitle_provinceWardOrNeither_br8Forms", () => {
    expect(searchTitle(DA_NANG, [], false, s, t)).toBe("Tin cho thuê tại Đà Nẵng");
    expect(searchTitle(DA_NANG, [HAI_CHAU], false, s, t)).toBe("Tin cho thuê tại Phường Hải Châu, Đà Nẵng");
    expect(searchTitle(DA_NANG, [HAI_CHAU, HOA_VANG], false, s, t)).toBe("Tin cho thuê");
    expect(searchTitle(null, [], false, s, t)).toBe("Tin cho thuê");
    // listing-search E07-S9 spec 3.7 point 5 (BR-8): the place is the title only when it is the only filter, so any
    // applied rent gives the main title.
    expect(searchTitle(DA_NANG, [], true, s, t)).toBe("Tin cho thuê");
    expect(searchTitle(DA_NANG, [HAI_CHAU], true, s, t)).toBe("Tin cho thuê");
    expect(searchTitle(null, [], true, s, t)).toBe("Tin cho thuê");
  });

  it("searchTexts_orderNamesAndChipLabels", () => {
    expect(orderName("latest", s)).toBe("Ngày xác nhận gần nhất");
    expect(orderName("rent-asc", s)).toBe("Giá thấp đến cao");
    expect(orderName("rent-desc", s)).toBe("Giá cao đến thấp");
    expect(wardText(HAI_CHAU, t)).toBe("Phường Hải Châu");
    expect(wardText(HOA_VANG, t)).toBe("Xã Hòa Vang");
    expect(wardText({ code: "1", name: "Bạch Long Vĩ", type: "SPECIAL_ZONE" }, t)).toBe("Đặc khu Bạch Long Vĩ");
    expect(chipRemoveLabel("Đà Nẵng", s)).toBe("Bỏ bộ lọc Đà Nẵng");
    expect(chipRemoveLabel(wardText(HAI_CHAU, t), s)).toBe("Bỏ bộ lọc Phường Hải Châu");
  });
});
