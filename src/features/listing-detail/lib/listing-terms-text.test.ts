import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import vi from "@/i18n/messages/vi.json";

import type { ListingDetailTranslate, PublicListing } from "../types";

import {
  areaText,
  depositText,
  feeRowText,
  feeSentenceText,
  feeText,
  hasOtherMandatoryFees,
  minimumTermText,
  noFeeText,
  paymentPeriodText,
  rentText,
  roomsText,
} from "./listing-terms-text";

// The terms of a listing page as text (listing-detail E07-S1 spec E07S1-D12, BR-3; DP-7 to DP-11, U-4).
const t: ListingDetailTranslate = createTranslator({ locale: "vi", messages: vi, namespace: "ListingDetail" });

type Fee = PublicListing["terms"]["mandatoryFees"][number];

const amountFee = (amount: number, chargeUnit: Fee["chargeUnit"], name = "Phí"): Fee => ({
  name,
  basis: "AMOUNT",
  amount,
  currency: "VND",
  chargeUnit,
});
const included: Fee = { name: "Phí rác", basis: "INCLUDED", amount: null, currency: null, chargeUnit: null };
const providerTariff: Fee = { name: "Tiền nước", basis: "PROVIDER_TARIFF", amount: null, currency: null, chargeUnit: null };

describe("listing terms text", () => {
  it("listingTermsText_rent_dotSeparatedPerMonth", () => {
    expect(rentText(t, { amount: 8_000_000, currency: "VND", unit: "MONTH" })).toBe("8.000.000 ₫/tháng");
  });

  it("listingTermsText_feeSentence_amountNonZero_some", () => {
    expect(hasOtherMandatoryFees([amountFee(3500, "PER_KWH")])).toBe(true);
    expect(feeSentenceText(t, [amountFee(3500, "PER_KWH")])).toBe("Có phí bắt buộc khác");
  });

  it("listingTermsText_feeSentence_providerTariff_some", () => {
    expect(feeSentenceText(t, [providerTariff])).toBe("Có phí bắt buộc khác");
  });

  it("listingTermsText_feeSentence_onlyIncluded_none", () => {
    expect(hasOtherMandatoryFees([included])).toBe(false);
    expect(feeSentenceText(t, [included])).toBe("Không có phí bắt buộc khác");
  });

  it("listingTermsText_feeSentence_onlyZeroAmount_none", () => {
    expect(feeSentenceText(t, [amountFee(0, "PER_MONTH")])).toBe("Không có phí bắt buộc khác");
  });

  it("listingTermsText_feeSentence_includedAndZero_none", () => {
    expect(feeSentenceText(t, [included, amountFee(0, "ONE_OFF")])).toBe("Không có phí bắt buộc khác");
  });

  it("listingTermsText_feeSentence_noFee_none", () => {
    expect(feeSentenceText(t, [])).toBe("Không có phí bắt buộc khác");
  });

  it("listingTermsText_deposit_monthsAmountOrNone", () => {
    expect(depositText(t, { basis: "MONTHS", months: 2, amount: null, currency: null })).toBe("2 tháng tiền thuê");
    expect(depositText(t, { basis: "AMOUNT", months: null, amount: 10_000_000, currency: "VND" })).toBe("10.000.000 ₫");
    expect(depositText(t, { basis: "MONTHS", months: 0, amount: null, currency: null })).toBe("Không cọc");
    expect(depositText(t, { basis: "AMOUNT", months: null, amount: 0, currency: "VND" })).toBe("Không cọc");
  });

  it("listingTermsText_termAndPeriod", () => {
    expect(minimumTermText(t, 12)).toBe("12 tháng");
    expect(paymentPeriodText(t, 1)).toBe("Trả hằng tháng");
    expect(paymentPeriodText(t, 3)).toBe("Trả mỗi 3 tháng");
  });

  it("listingTermsText_fees_eachUnitAndBasis", () => {
    expect(feeRowText(t, amountFee(3500, "PER_KWH", "Tiền điện"))).toBe("Tiền điện: 3.500 ₫/kWh");
    expect(feeText(t, amountFee(3500, "PER_KWH"))).toBe("3.500 ₫/kWh");
    expect(feeText(t, amountFee(100_000, "PER_M3"))).toBe("100.000 ₫/m³");
    expect(feeText(t, amountFee(300_000, "PER_MONTH"))).toBe("300.000 ₫/tháng");
    expect(feeText(t, amountFee(100_000, "PER_PERSON_PER_MONTH"))).toBe("100.000 ₫/người/tháng");
    expect(feeText(t, amountFee(150_000, "PER_VEHICLE_PER_MONTH"))).toBe("150.000 ₫/xe/tháng");
    expect(feeText(t, amountFee(500_000, "ONE_OFF"))).toBe("500.000 ₫ (một lần)");
    expect(feeText(t, included)).toBe("đã gồm trong giá thuê");
    expect(feeText(t, providerTariff)).toBe("theo giá nhà cung cấp");
    expect(feeText(t, amountFee(0, "PER_MONTH"))).toBe("miễn phí");
  });

  it("listingTermsText_fees_emptyList", () => {
    expect(noFeeText(t)).toBe("Không có khoản phí bắt buộc nào ngoài giá thuê.");
  });

  it("listingTermsText_areaAndRooms", () => {
    expect(areaText(t, 32.5)).toBe("32,5 m²");
    expect(areaText(t, 65)).toBe("65 m²");
    expect(areaText(t, 30.125)).toBe("30,13 m²");
    expect(roomsText(t, "bedrooms", 2)).toBe("2 phòng ngủ");
    expect(roomsText(t, "bathrooms", 1)).toBe("1 phòng tắm");
    expect(roomsText(t, "bedrooms", 0)).toBe("0 phòng ngủ");
  });
});
