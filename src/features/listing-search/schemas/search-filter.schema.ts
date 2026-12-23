import { z } from "zod";

import { CODE_VALUE, MAX_WARDS } from "../lib/search-state";

// The values of the navigation forms (listing-search E07-S8 spec 3.2, 6.4; E07S8-D2, D18), as the list API reads them
// (spec 4.1): a catalog code of 1 to 10 letters or digits, at most 10 wards, and one of the two rent orders of the
// address (the default order is written by no value).

/** A province code. */
export const provinceCodeSchema = z.string().regex(CODE_VALUE);

/** The ward codes of one search: each a code, at most 10 (BR-6). */
export const wardCodesSchema = z.array(z.string().regex(CODE_VALUE)).max(MAX_WARDS);

/** An order the address writes; with none, the default order "Ngày xác nhận gần nhất" (BR-4). */
export const searchOrderSchema = z.enum(["rent-asc", "rent-desc"]);
