import type { ListingDetailTranslate, PublicListing } from "../types";

// Codes and values of a listing's terms as Vietnamese text (listing-detail E07-S1 spec E07S1-D12, BR-3): numbers with
// the vi-VN grouping, no short form, nothing computed from two values.

type Terms = PublicListing["terms"];
type Fee = Terms["mandatoryFees"][number];

const WHOLE = new Intl.NumberFormat("vi-VN");
const AREA = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });

/** A number as the page shows it: "8.000.000", "3.500", "12". */
export function numberText(value: number): string {
  return WHOLE.format(value);
}

/** "8.000.000 ₫/tháng". */
export function rentText(t: ListingDetailTranslate, rent: Terms["monthlyRent"]): string {
  return t("rent", { amount: numberText(rent.amount) });
}

/**
 * Whether the listing asks another mandatory fee than the rent (BR-3): a fee with an amount other than 0, or one at the
 * provider's tariff. A fee included in the rent, or of 0, does not count.
 */
export function hasOtherMandatoryFees(fees: readonly Fee[]): boolean {
  return fees.some(
    (fee) => (fee.basis === "AMOUNT" && fee.amount !== null && fee.amount !== 0) || fee.basis === "PROVIDER_TARIFF",
  );
}

/** "Có phí bắt buộc khác" or "Không có phí bắt buộc khác", shown next to the rent. */
export function feeSentenceText(t: ListingDetailTranslate, fees: readonly Fee[]): string {
  return hasOtherMandatoryFees(fees) ? t("fees.some") : t("fees.none");
}

/** "2 tháng tiền thuê", "10.000.000 ₫", or "Không cọc" when the months or the amount is 0. */
export function depositText(t: ListingDetailTranslate, deposit: Terms["deposit"]): string {
  if (deposit.basis === "MONTHS") {
    return deposit.months ? t("deposit.months", { months: numberText(deposit.months) }) : t("deposit.none");
  }
  return deposit.amount ? t("money", { amount: numberText(deposit.amount) }) : t("deposit.none");
}

/** "12 tháng". */
export function minimumTermText(t: ListingDetailTranslate, months: number): string {
  return t("minimumTerm", { months: numberText(months) });
}

/** "Trả hằng tháng" for 1, else "Trả mỗi 3 tháng". */
export function paymentPeriodText(t: ListingDetailTranslate, months: number): string {
  return months === 1 ? t("paymentPeriod.monthly") : t("paymentPeriod.every", { months: numberText(months) });
}

/** The value of one fee: "3.500 ₫/kWh", "đã gồm trong giá thuê", "theo giá nhà cung cấp", "miễn phí" for 0. */
export function feeText(t: ListingDetailTranslate, fee: Fee): string {
  if (fee.basis === "INCLUDED") return t("feeValues.INCLUDED");
  if (fee.basis === "PROVIDER_TARIFF") return t("feeValues.PROVIDER_TARIFF");
  if (fee.amount === 0) return t("feeValues.free");
  const amount = numberText(fee.amount ?? 0);
  return fee.chargeUnit === null ? t("money", { amount }) : t(`feeValues.${fee.chargeUnit}`, { amount });
}

/** One fee row: its name as the listing holds it, then its value. */
export function feeRowText(t: ListingDetailTranslate, fee: Fee): string {
  return t("fees.row", { name: fee.name, value: feeText(t, fee) });
}

/** The sentence of an empty fee list. */
export function noFeeText(t: ListingDetailTranslate): string {
  return t("fees.empty");
}

/** "32,5 m²", "65 m²": at most two decimals. */
export function areaText(t: ListingDetailTranslate, areaSqm: number): string {
  return t("area", { area: AREA.format(areaSqm) });
}

/** "2 phòng ngủ", "1 phòng tắm"; a recorded 0 is a value (E07S1-D4). */
export function roomsText(t: ListingDetailTranslate, room: "bedrooms" | "bathrooms", count: number): string {
  return t(room, { count: numberText(count) });
}
