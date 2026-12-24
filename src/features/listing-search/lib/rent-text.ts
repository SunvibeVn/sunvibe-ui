import type { ListingSearchTranslate } from "../types";

// The rents as the pages write them (listing-search E07-S9 spec 3.7, 3.8, 6.2; BR-3, BR-7): an applied amount with the
// vi-VN dot groups, in its field and in the rent chip, and the card's rent with a comma between groups of three.

const DOT_GROUPS = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });
const COMMA_GROUPS = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** The sign of the Vietnamese đồng after an amount of the chip, as the detail page writes a rent. */
const DONG = "₫";

/** An applied amount in its field: "5.000.000"; no amount, an empty field. */
export function rentFieldText(amount: number | null): string {
  return amount === null ? "" : DOT_GROUPS.format(amount);
}

/** One end of the chip: "5.000.000 ₫". */
function chipAmount(amount: number): string {
  return `${rentFieldText(amount)} ${DONG}`;
}

/**
 * The rent chip (spec 3.7 point 4, brief example 8): "Giá từ 5.000.000 ₫", "Giá đến 2.000.000 ₫" or "Giá từ 5.000.000 ₫
 * đến 8.000.000 ₫"; a rent of 0 is a value. With neither end there is no chip, and no text.
 */
export function rentChipText(from: number | null, to: number | null, s: ListingSearchTranslate): string {
  if (from !== null && to !== null) return s("search.rentChipBoth", { from: chipAmount(from), to: chipAmount(to) });
  if (from !== null) return s("search.rentChipFrom", { from: chipAmount(from) });
  if (to !== null) return s("search.rentChipTo", { to: chipAmount(to) });
  return "";
}

/** The card's rent (spec 3.8 item 6): all digits, a comma between groups of three, "7,500,000". */
export function cardRent(amount: number): string {
  return COMMA_GROUPS.format(amount);
}
