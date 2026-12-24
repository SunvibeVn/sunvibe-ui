import { z } from "zod";

import type { HomeArea, HomeRange } from "../lib/home-search-state";

// The values of the home form and of "Sắp xếp:" (listing-search E07-S9 spec 3.1 to 3.3; BR-3, BR-4, BR-20; E07S9-D8,
// D10). Apart from the search page's schemas, so the home page loads only these.

/** An area as the box "Khu vực" writes it: "ward:20194" or "province:48", the code in the catalog's pattern. */
export const homeAreaSchema = z
  .string()
  .regex(/^(?:ward|province):[0-9A-Za-z]{1,10}$/)
  .transform((value): HomeArea => {
    const [kind, code] = value.split(":");
    return { kind: kind === "ward" ? "ward" : "province", code };
  });

/** One of the four options of "Khoảng giá" (`HOME_RANGES`). */
export const homeRangeSchema = z.enum(["range1", "range2", "range3", "range4"]) satisfies z.ZodType<HomeRange>;

/** One of the two orders the address writes; the default order "Mới nhất" is written by no value. */
export const homeOrderSchema = z.enum(["rent-asc", "rent-desc"]);
