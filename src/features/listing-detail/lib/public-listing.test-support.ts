import type { PublicListing } from "../types";

/**
 * One shown listing as the anonymous read answers it (listing-detail E07-S1 spec 4.1), typed by the generated client,
 * so a required field it lacks fails the typecheck. `liveOn` and `lastConfirmedOn` are two different dates (DP-6).
 * The E2E stub of e2e/support/public-listing-stub.ts answers the same values.
 */
export const PUBLIC_LISTING: PublicListing = {
  code: "TD-2222-2222",
  urlWords: "can-ho-chung-cu-2-phong-ngu-phuong-hai-chau",
  transactionType: "LONG_TERM_RENT",
  propertyType: "APARTMENT",
  provinceCode: "48",
  provinceName: "Đà Nẵng",
  wardCode: "20242",
  wardName: "Hải Châu",
  wardType: "WARD",
  bedrooms: 2,
  bathrooms: 1,
  areaSqm: 65,
  terms: {
    monthlyRent: { amount: 8_000_000, currency: "VND", unit: "MONTH" },
    deposit: { basis: "MONTHS", months: 2, amount: null, currency: null },
    minimumTermMonths: 12,
    paymentPeriodMonths: 1,
    mandatoryFees: [{ name: "Tiền điện", basis: "AMOUNT", amount: 3500, currency: "VND", chargeUnit: "PER_KWH" }],
  },
  title: "Căn hộ gần sông Hàn, ban công rộng",
  description: "Căn hộ sáng, thoáng, nội thất đầy đủ.\nGần chợ Hàn và cầu Rồng.",
  features: {
    furnishing: "FULL",
    airConditioner: true,
    waterHeater: false,
    fridge: true,
    washingMachine: null,
    kitchen: null,
    balcony: false,
    elevator: false,
    motorbikeParking: false,
    carParking: false,
    internet: true,
    pets: null,
    noSharedLandlord: false,
    flexibleHours: false,
  },
  liveOn: "2026-12-01",
  lastConfirmedOn: "2026-12-03",
  surveyVisitedOn: "2026-11-20",
};
