import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import { type ListingDetailTranslate, listingPath } from "@/features/listing-detail";
import vi from "@/i18n/messages/vi.json";

import type { ListingSearchTranslate } from "../types";

import { listingCardModel } from "./listing-card-model";
import { PUBLIC_LISTING_CARD } from "./public-listing-card.test-support";

// One card of the home list (listing-search E07-S13 spec E07S13-D18, BR-7; AC-2): the detail's texts, in the brief's
// order, and the confirmation date only when it reads.
const t: ListingDetailTranslate = createTranslator({ locale: "vi", messages: vi, namespace: "ListingDetail" });
const s: ListingSearchTranslate = createTranslator({ locale: "vi", messages: vi, namespace: "ListingSearch" });

describe("listingCardModel", () => {
  it("listingCardModel_texts_inBriefOrder", () => {
    expect(listingCardModel(PUBLIC_LISTING_CARD, t, s)).toEqual({
      href: listingPath(PUBLIC_LISTING_CARD),
      rent: "8.000.000 ₫/tháng",
      feeSentence: "Có phí bắt buộc khác",
      title: "Căn hộ gần sông Hàn, ban công rộng",
      typeAndPlace: "Căn hộ chung cư · Phường Hải Châu, Đà Nẵng",
      roomsAndArea: "2 phòng ngủ · 1 phòng tắm · 65 m²",
      confirmedOrNull: "Người cho thuê xác nhận còn trống ngày 03/12/2026",
    });
    expect(listingPath(PUBLIC_LISTING_CARD)).toBe("/properties/can-ho-chung-cu-2-phong-ngu-phuong-hai-chau-td-2222-2222");
  });

  it("listingCardModel_dateNotParsing_noConfirmationLine", () => {
    for (const lastConfirmedOn of ["", "03/12/2026", "2026-12-3", "2026-12-03T00:00:00Z", "not a date"]) {
      expect(listingCardModel({ ...PUBLIC_LISTING_CARD, lastConfirmedOn }, t, s).confirmedOrNull, lastConfirmedOn).toBeNull();
    }
  });

  it("listingCardModel_noWardOrType_partsLeftOut", () => {
    const noWard = { ...PUBLIC_LISTING_CARD, wardName: null, wardType: null } as const;
    const cases: Array<[typeof PUBLIC_LISTING_CARD, string | null]> = [
      [noWard, "Căn hộ chung cư · Đà Nẵng"],
      [{ ...PUBLIC_LISTING_CARD, propertyType: null }, "Phường Hải Châu, Đà Nẵng"],
      [{ ...noWard, provinceName: null }, "Căn hộ chung cư"],
      [{ ...noWard, provinceName: null, propertyType: null }, null],
    ];
    for (const [card, typeAndPlace] of cases) {
      expect(listingCardModel(card, t, s).typeAndPlace, String(typeAndPlace)).toBe(typeAndPlace);
    }
    const noFees = listingCardModel({ ...PUBLIC_LISTING_CARD, mandatoryFees: [] }, t, s);
    expect(noFees.feeSentence).toBe("Không có phí bắt buộc khác");
  });
});
