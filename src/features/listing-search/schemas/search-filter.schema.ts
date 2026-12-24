import { z } from "zod";

import { CODE_VALUE, MAX_WARDS } from "../lib/search-state";

// The values of the navigation forms (listing-search E07-S8 spec 3.2, 6.4; E07S8-D2, D18), as the list API reads them
// (spec 4.1): a catalog code of 1 to 10 letters or digits, at most 10 wards, one of the two rent orders of the
// address (the default order is written by no value), and a typed rent (E07-S9 spec 3.7).

/** A province code. */
export const provinceCodeSchema = z.string().regex(CODE_VALUE);

/** The ward codes of one search: each a code, at most 10 (BR-6). */
export const wardCodesSchema = z.array(z.string().regex(CODE_VALUE)).max(MAX_WARDS);

/** An order the address writes; with none, the default order "Ngày xác nhận gần nhất" (BR-4). */
export const searchOrderSchema = z.enum(["rent-asc", "rent-desc"]);

/** Digits alone. */
const PLAIN_DIGITS = /^[0-9]+$/;
/** Digits in correct groups of three, each separator a dot, a comma or one space. */
const GROUPS_OF_THREE = /^[0-9]{1,3}(?:[., ][0-9]{3})+$/;
/** The most digits an amount has: 999,999,999,999,999 (listing-search E07S9-D1). */
const MAX_RENT_DIGITS = 15;

/**
 * A typed rent (listing-search E07-S9 spec 3.7 points 1 and 2; E07S9-P9): the spaces around the text dropped, then digits,
 * or digits in groups of three ("5.000.000", "5,000,000", "5 000 000"), at most 15 of them; the amount, or null for
 * any other text, which the address then leaves out (BR-6 ignores an invalid value; the form has no error state).
 */
export const typedRentSchema = z.string().transform((text): number | null => {
  const trimmed = text.trim();
  if (!PLAIN_DIGITS.test(trimmed) && !GROUPS_OF_THREE.test(trimmed)) return null;
  const digits = trimmed.replace(/[., ]/g, "");
  return digits.length > MAX_RENT_DIGITS ? null : Number(digits);
});
