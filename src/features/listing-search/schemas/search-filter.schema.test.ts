import { describe, expect, it } from "vitest";

import { provinceCodeSchema, searchOrderSchema, wardCodesSchema } from "./search-filter.schema";

// The values of the navigation forms (listing-search E07-S8 spec 3.2, 6.4; E07S8-D2, D18): a code of 1 to 10 letters
// or digits, at most 10 wards, and one of the two rent orders (the default order is written by no value).
describe("search-filter.schema", () => {
  it("searchFilterSchema_codesWardsOrder_validAndRefused", () => {
    for (const code of ["48", "01", "20194", "AbC0123456"]) {
      expect(provinceCodeSchema.safeParse(code).success, code).toBe(true);
    }
    for (const value of ["", "4-8", "12345678901", " 48", "48 ", "4 8", "Đà", null, 48]) {
      expect(provinceCodeSchema.safeParse(value).success, String(value)).toBe(false);
    }

    const ten = Array.from({ length: 10 }, (_, index) => `2019${index}`);
    expect(wardCodesSchema.safeParse([]).success).toBe(true);
    expect(wardCodesSchema.safeParse(ten).success).toBe(true);
    expect(wardCodesSchema.safeParse([...ten, "20200"]).success).toBe(false);
    expect(wardCodesSchema.safeParse(["20194", "2019,4"]).success).toBe(false);
    expect(wardCodesSchema.safeParse(["20194", ""]).success).toBe(false);

    expect(searchOrderSchema.safeParse("rent-asc").success).toBe(true);
    expect(searchOrderSchema.safeParse("rent-desc").success).toBe(true);
    for (const value of ["latest", "RENT_ASC", "rent_asc", "Rent-asc", "", "price"]) {
      expect(searchOrderSchema.safeParse(value).success, value).toBe(false);
    }
  });
});
