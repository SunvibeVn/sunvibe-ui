import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import vi from "@/i18n/messages/vi.json";

import type { ListingDetailTranslate, PublicListing } from "../types";

import { listingDetailModel } from "./listing-detail-model";
import { PUBLIC_LISTING } from "./public-listing.test-support";

// What the sections of a listing page show (listing-detail E07-S1 spec E07S1-D12, BR-2 groups 1 to 9; DP-2, U-2; E07-S3
// spec E07S3-D13, D21). The fixture's liveOn is 2026-12-01, its lastConfirmedOn 2026-12-03 (shown only in the KT-3
// line) and its surveyVisitedOn 2026-11-20 (the KT-1 line).
const t: ListingDetailTranslate = createTranslator({ locale: "vi", messages: vi, namespace: "ListingDetail" });

const NO_PLACE = {
  provinceCode: null,
  provinceName: null,
  wardCode: null,
  wardName: null,
  wardType: null,
} satisfies Partial<PublicListing>;

const ALL_FEATURES: PublicListing["features"] = {
  furnishing: "FULL",
  airConditioner: true,
  waterHeater: true,
  fridge: true,
  washingMachine: "PRIVATE",
  kitchen: "PRIVATE",
  balcony: true,
  elevator: true,
  motorbikeParking: true,
  carParking: true,
  internet: true,
  pets: "ALLOWED",
  noSharedLandlord: true,
  flexibleHours: true,
};

describe("listingDetailModel", () => {
  it("listingDetailModel_placeLine_typeKindWardProvince", () => {
    expect(listingDetailModel(PUBLIC_LISTING, t).placeLine).toBe("Căn hộ chung cư · Phường Hải Châu, Đà Nẵng");
    expect(
      listingDetailModel({ ...PUBLIC_LISTING, wardType: "COMMUNE", wardName: "Hòa Vang" }, t).placeLine,
    ).toBe("Căn hộ chung cư · Xã Hòa Vang, Đà Nẵng");
    expect(
      listingDetailModel({ ...PUBLIC_LISTING, wardType: "SPECIAL_ZONE", wardName: "Hoàng Sa" }, t).placeLine,
    ).toBe("Căn hộ chung cư · Đặc khu Hoàng Sa, Đà Nẵng");
  });

  it("listingDetailModel_nullTypeOrPlace_partLeftOut", () => {
    expect(listingDetailModel({ ...PUBLIC_LISTING, propertyType: null }, t).placeLine).toBe("Phường Hải Châu, Đà Nẵng");
    expect(listingDetailModel({ ...PUBLIC_LISTING, ...NO_PLACE }, t).placeLine).toBe("Căn hộ chung cư");
    expect(listingDetailModel({ ...PUBLIC_LISTING, ...NO_PLACE, propertyType: null }, t).placeLine).toBeNull();
  });

  it("listingDetailModel_roomsLine_zeroIsAValue", () => {
    expect(listingDetailModel(PUBLIC_LISTING, t).roomsLine).toBe("2 phòng ngủ · 1 phòng tắm · 65 m²");
    expect(listingDetailModel({ ...PUBLIC_LISTING, bedrooms: 0 }, t).roomsLine).toBe("0 phòng ngủ · 1 phòng tắm · 65 m²");
  });

  it("listingDetailModel_features_selectedInBr3Order", () => {
    expect(listingDetailModel({ ...PUBLIC_LISTING, features: ALL_FEATURES }, t).features).toEqual([
      "Nội thất: đầy đủ",
      "Điều hòa",
      "Máy nước nóng",
      "Tủ lạnh",
      "Máy giặt: riêng",
      "Bếp: riêng",
      "Ban công",
      "Thang máy",
      "Chỗ để xe máy",
      "Chỗ để ô tô",
      "Internet",
      "Vật nuôi: được",
      "Không chung chủ",
      "Giờ giấc tự do",
    ]);
    const other: PublicListing["features"] = {
      ...ALL_FEATURES,
      furnishing: "BASIC",
      washingMachine: "SHARED",
      kitchen: "SHARED",
      pets: "NOT_ALLOWED",
    };
    expect(listingDetailModel({ ...PUBLIC_LISTING, features: other }, t).features).toEqual(
      expect.arrayContaining(["Nội thất: cơ bản", "Máy giặt: dùng chung", "Bếp: dùng chung", "Vật nuôi: không được"]),
    );
    expect(
      listingDetailModel({ ...PUBLIC_LISTING, features: { ...ALL_FEATURES, furnishing: "NONE" } }, t).features[0],
    ).toBe("Nội thất: không có");
    expect(listingDetailModel(PUBLIC_LISTING, t).features).toEqual(["Nội thất: đầy đủ", "Điều hòa", "Tủ lạnh", "Internet"]);
    const none: PublicListing["features"] = {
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
    expect(listingDetailModel({ ...PUBLIC_LISTING, features: none }, t).features).toEqual([]);
  });

  it("listingDetailModel_flexibleHoursNotChosen_nothing: without free hours the list has no word of it; with it alone, only 'Giờ giấc tự do' (listing-search E07-S9 spec 3.9)", () => {
    const without = listingDetailModel({ ...PUBLIC_LISTING, features: { ...ALL_FEATURES, flexibleHours: false } }, t).features;
    expect(without).not.toContain("Giờ giấc tự do");
    expect(without.at(-1)).toBe("Không chung chủ");
    const only: PublicListing["features"] = {
      ...PUBLIC_LISTING.features,
      furnishing: null,
      airConditioner: false,
      fridge: false,
      internet: false,
      flexibleHours: true,
    };
    expect(listingDetailModel({ ...PUBLIC_LISTING, features: only }, t).features).toEqual(["Giờ giấc tự do"]);
  });

  it("listingDetailModel_updatedLine_liveOnNeverLastConfirmedOn", () => {
    const model = listingDetailModel(PUBLIC_LISTING, t);

    expect(model.updatedLine).toBe("Cập nhật ngày 01/12/2026");
    expect(JSON.stringify(model)).not.toContain("2026-12-03");
    expect(model.updatedLine).not.toContain("03/12/2026");
    expect(model.confirmedLine).toContain("03/12/2026");
  });

  it("listingDetailModel_checkLines", () => {
    const model = listingDetailModel({ ...PUBLIC_LISTING, surveyVisitedOn: "2026-11-20", lastConfirmedOn: "2026-12-03" }, t);

    expect(model.surveyedLineOrNull).toBe(
      "Nhân viên 43space đã đến xem căn tận nơi ngày 20/11/2026; biên bản khảo sát do một nhân viên khác của 43space duyệt.",
    );
    expect(model.agreementLine).toBe(
      "Người cho thuê đã ký thỏa thuận cho 43space quảng cáo căn này và đã xác nhận giá thuê, tiền cọc và đủ các khoản phí bắt buộc ghi trên trang; một quản lý của 43space đã đối chiếu với văn bản đã ký.",
    );
    expect(model.confirmedLine).toBe("Người cho thuê xác nhận với nhân viên 43space là căn còn trống, ngày 03/12/2026.");
    // E07S3-D21: the dates reach the page as dd/MM/yyyy only.
    expect(JSON.stringify(model)).not.toContain("2026-11-20");

    expect(listingDetailModel({ ...PUBLIC_LISTING, surveyVisitedOn: null }, t).surveyedLineOrNull).toBeNull();
  });

  it("listingDetailModel_modeAndCode", () => {
    const model = listingDetailModel(PUBLIC_LISTING, t);

    expect(model.modeAndCodeLine).toBe("Cho thuê dài hạn · Mã tin TD-2222-2222");
    expect(model.code).toBe("TD-2222-2222");
    expect(model.rentLine).toBe("8.000.000 ₫/tháng");
    expect(model.feeSentence).toBe("Có phí bắt buộc khác");
    expect(model.title).toBe(PUBLIC_LISTING.title);
    expect(model.terms).toEqual({
      rent: "8.000.000 ₫/tháng",
      deposit: "2 tháng tiền thuê",
      minimumTerm: "12 tháng",
      paymentPeriod: "Trả hằng tháng",
      fees: ["Tiền điện: 3.500 ₫/kWh"],
      feesEmpty: "Không có khoản phí bắt buộc nào ngoài giá thuê.",
    });
    const noFees = { ...PUBLIC_LISTING.terms, mandatoryFees: [] };
    expect(listingDetailModel({ ...PUBLIC_LISTING, terms: noFees }, t).terms.fees).toBeNull();
  });
});
