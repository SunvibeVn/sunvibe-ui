import type { PriceUnit } from "../types";

import { type OwnerLeadsKey, priceUnitLabelKey } from "./labels";

// The Vietnam time helpers live in `@/lib/format/vietnam-time`; re-exported for the lead features.
export { formatDate, formatDateTime, instantToLocalInput, localInputToInstant } from "@/lib/format/vietnam-time";

/**
 * A typed whole VND amount: plain digits, or groups of three with one separator throughout and a first group that
 * does not start with 0, so `12,5` and `0,500` are refused (`012.000` with them); `1,500` reads as 1500 (SV-176,
 * owner 2026-11-07). Shared by the requirement dialog (owner-leads) and the checklist money cells (surveys).
 */
export const WHOLE_AMOUNT = /^\d+$|^[1-9]\d{0,2}([\s.,])\d{3}(?:\1\d{3})*$/;

const VND = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });

/** A whole VND amount as `3.500.000 ₫`; an int64 string above 2^53 stays exact as a bigint. */
export function formatVnd(amount: number | string): string {
  return VND.format(typeof amount === "string" && /^-?\d+$/.test(amount) ? BigInt(amount) : Number(amount));
}

/**
 * `3.500.000 ₫/month`: `Intl` VND amount followed by the unit suffix. `label` reads an `OwnerLeads` key (pass the
 * component's `t`): the suffix is `PRICE_UNIT_LABEL[unit]` ("/night", "/month", " (sale price)").
 */
export function formatPrice(
  price: { amount: number | string; unit: PriceUnit | string },
  label: (key: OwnerLeadsKey) => string,
): string {
  // A unit this UI does not know gives the amount alone, never a raw code or "undefined".
  const unitKey = priceUnitLabelKey(price.unit);
  return `${formatVnd(price.amount)}${unitKey === null ? "" : label(unitKey)}`;
}
