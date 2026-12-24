import { describe, expect, it } from "vitest";

import { homeAreaSchema, homeOrderSchema, homeRangeSchema } from "./home-search.schema";

// The values of the home form and of "Sắp xếp:" (listing-search E07-S9 spec 3.1 to 3.3; BR-3, BR-4, BR-20; E07S9-D8,
// D10): an area as the box writes it, one of the four ranges, one of the two orders the address writes. Anything else
// fails, and the step leaves it out (BR-6).
describe("home-search.schema", () => {
  it("homeSearchSchema_areaRangeOrder_validAndRefused", () => {
    expect(homeAreaSchema.parse("ward:20194")).toEqual({ kind: "ward", code: "20194" });
    expect(homeAreaSchema.parse("province:48")).toEqual({ kind: "province", code: "48" });
    expect(homeAreaSchema.parse("ward:Ab12345678")).toEqual({ kind: "ward", code: "Ab12345678" });
    for (const refused of ["", "20194", "ward:", "ward:20 194", "ward:12345678901", "district:48", " ward:20194", "WARD:20194", "ward:20194:1", null, 20194]) {
      expect(homeAreaSchema.safeParse(refused).success, String(refused)).toBe(false);
    }

    for (const range of ["range1", "range2", "range3", "range4"]) expect(homeRangeSchema.parse(range)).toBe(range);
    for (const refused of ["", "range0", "range5", "0-5", "Range1", null]) {
      expect(homeRangeSchema.safeParse(refused).success, String(refused)).toBe(false);
    }

    for (const order of ["rent-asc", "rent-desc"]) expect(homeOrderSchema.parse(order)).toBe(order);
    // The default order is written by no value; any other value is no order.
    for (const refused of ["", "latest", "RENT_ASC", "price-asc", null]) {
      expect(homeOrderSchema.safeParse(refused).success, String(refused)).toBe(false);
    }
  });
});
