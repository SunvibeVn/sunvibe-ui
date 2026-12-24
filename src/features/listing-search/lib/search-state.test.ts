import { describe, expect, it } from "vitest";

import {
  CODE_VALUE,
  LAST_SEARCH_PAGE,
  MAX_WARDS,
  SEARCH_PATH,
  appliedHref,
  firstRent,
  parseSearchQuery,
  queryTextOf,
  rentApplied,
  searchHref,
  toListQuery,
} from "./search-state";

/** No rent applied, as most applied values of this file have it. */
const NO_RENT = { rentFrom: null, rentTo: null } as const;

// The search address (listing-search E07-S8 spec 3.2; E07S8-D2; S8-AC-13, S8-AC-14, S8-AC-16): what is read from an
// address, the canonical address every link and form builds, and the list query of the applied values.
describe("search-state", () => {
  it("search-state constants", () => {
    expect(SEARCH_PATH).toBe("/rentals/long-term");
    expect(LAST_SEARCH_PAGE).toBe(50);
    expect(MAX_WARDS).toBe(10);
    expect(CODE_VALUE.test("48")).toBe(true);
    expect(CODE_VALUE.test("AbC0123456")).toBe(true);
    expect(CODE_VALUE.test("12345678901")).toBe(false);
    expect(CODE_VALUE.test("4-8")).toBe(false);
    expect(CODE_VALUE.test("")).toBe(false);
  });

  it("parseSearchQuery_patternsAndFirstValues_rawValuesInAddressOrder", () => {
    const raw = parseSearchQuery(
      "province=4-8&province=48&province=01&ward=x%20y&ward=20242&ward=20194&ward=20242&ward=&sort=PRICE&sort=rent-desc&sort=rent-asc&type=HOUSE",
    );

    expect(raw).toEqual({
      provinces: ["48", "01"],
      wards: ["20242", "20194", "20242"],
      rentFrom: null,
      rentTo: null,
      order: "rent-desc",
      page: null,
      pageGiven: false,
    });
    expect(parseSearchQuery("")).toEqual({
      provinces: [],
      wards: [],
      rentFrom: null,
      rentTo: null,
      order: "latest",
      page: null,
      pageGiven: false,
    });
    // The order's names are case-sensitive, as the address writes them.
    expect(parseSearchQuery("sort=RENT-ASC&sort=latest").order).toBe("latest");
    // A code of eleven characters or with a sign is no code.
    expect(parseSearchQuery("province=12345678901&ward=2024%2B2").provinces).toEqual([]);
  });

  it("parseSearchQuery_page_leadingZerosAboveFiftyAndGiven", () => {
    expect(parseSearchQuery("page=003")).toMatchObject({ page: 3, pageGiven: true });
    expect(parseSearchQuery("page=50")).toMatchObject({ page: 50, pageGiven: true });
    expect(parseSearchQuery("page=abc&page=0&page=7&page=8")).toMatchObject({ page: 7, pageGiven: true });
    for (const malformed of ["page=51", "page=0", "page=", "page=abc", "page=1.5", "page=-2", "page=100", "page=%201"]) {
      expect(parseSearchQuery(malformed), malformed).toMatchObject({ page: null, pageGiven: true });
    }
    expect(parseSearchQuery("province=48")).toMatchObject({ page: null, pageGiven: false });
  });

  it("searchHref_canonicalOrder_provinceWardsAscendingSortPage", () => {
    expect(searchHref({ province: "48", wards: ["20242", "20194", "20242"], order: "rent-asc", page: 3 })).toBe(
      "/rentals/long-term?province=48&ward=20194&ward=20242&sort=rent-asc&page=3",
    );
    expect(searchHref({ province: "48", order: "rent-desc" })).toBe("/rentals/long-term?province=48&sort=rent-desc");
    expect(searchHref({ province: "48", wards: ["20242"], page: 2 })).toBe("/rentals/long-term?province=48&ward=20242&page=2");
  });

  it("searchHref_defaults_leftOut", () => {
    expect(searchHref({})).toBe("/rentals/long-term");
    expect(searchHref({ province: null, wards: [], order: "latest", page: 1 })).toBe("/rentals/long-term");
    expect(searchHref({ province: "48", order: "latest", page: 1 })).toBe("/rentals/long-term?province=48");
  });

  it("appliedHref_samePlaceAndOrder_pageOneUnlessGiven", () => {
    const applied = {
      province: { code: "48" },
      wards: [{ code: "20242" }, { code: "20194" }],
      ...NO_RENT,
      order: "rent-desc" as const,
      page: 7,
    };

    expect(appliedHref(applied)).toBe("/rentals/long-term?province=48&ward=20194&ward=20242&sort=rent-desc");
    expect(appliedHref(applied, { page: 3 })).toBe(
      "/rentals/long-term?province=48&ward=20194&ward=20242&sort=rent-desc&page=3",
    );
    expect(appliedHref(applied, { order: "latest" })).toBe("/rentals/long-term?province=48&ward=20194&ward=20242");
    expect(appliedHref({ province: null, wards: [], ...NO_RENT, order: "latest", page: 4 })).toBe("/rentals/long-term");
  });

  it("queryTextOf_repeatedKeys_keptInOrder", () => {
    expect(queryTextOf({ province: "48", ward: ["20242", "20194"], x: undefined, q: "a#b c", sort: "rent-asc" })).toBe(
      "province=48&ward=20242&ward=20194&q=a%23b+c&sort=rent-asc",
    );
    expect(queryTextOf({})).toBe("");
    // What the text holds reads back as the same values.
    expect(parseSearchQuery(queryTextOf({ ward: ["20242", "20194"], page: ["x", "04"] }))).toEqual({
      provinces: [],
      wards: ["20242", "20194"],
      rentFrom: null,
      rentTo: null,
      order: "latest",
      page: 4,
      pageGiven: true,
    });
  });

  it("toListQuery_appliedValuesOnly_defaultOrderLeftOut", () => {
    // Page 3 without a filter and in the default order: `page` alone, as the home read sends it (S8-AC-39).
    expect(toListQuery({ province: null, wards: [], ...NO_RENT, order: "latest", page: 3 })).toEqual({ page: 3 });
    expect(
      toListQuery({
        province: { code: "48" },
        wards: [{ code: "20242" }, { code: "20194" }],
        ...NO_RENT,
        order: "rent-asc",
        page: 1,
      }),
    ).toEqual({ page: 1, province: "48", ward: ["20194", "20242"], sort: "RENT_ASC" });
    expect(toListQuery({ province: { code: "48" }, wards: [], ...NO_RENT, order: "rent-desc", page: 2 })).toEqual({
      page: 2,
      province: "48",
      sort: "RENT_DESC",
    });
  });

  // listing-search E07-S9 spec 3.6 (US-6, BR-6; E07S9-D6): `rent-from` and `rent-to`.
  it("parseSearchQuery_rents_firstValidValueElseIgnored", () => {
    for (const skipped of ["abc", "-1", "5.000", "", "1000000000000000", "+5", "5 000", "1e6"]) {
      expect(firstRent([skipped, "7"]), skipped).toBe(7);
      expect(firstRent([skipped]), skipped).toBeNull();
    }
    expect(firstRent(["007"])).toBe(7);
    expect(firstRent(["999999999999999"])).toBe(999_999_999_999_999);
    expect(firstRent(["0000999999999999999"])).toBe(999_999_999_999_999);
    expect(firstRent([])).toBeNull();

    expect(parseSearchQuery("rent-from=abc&rent-from=007&rent-from=9&rent-to=-1&rent-to=8000000&province=48")).toMatchObject({
      provinces: ["48"],
      rentFrom: 7,
      rentTo: 8_000_000,
    });
    // Each name alone; an inverted pair is read as it stands (the page decides it, spec 3.6).
    expect(parseSearchQuery("rent-to=2000000")).toMatchObject({ rentFrom: null, rentTo: 2_000_000 });
    expect(parseSearchQuery("rent-from=9000000&rent-to=1000000")).toMatchObject({ rentFrom: 9_000_000, rentTo: 1_000_000 });
    // The names are as the address writes them.
    expect(parseSearchQuery("rentFrom=5&RENT-FROM=6")).toMatchObject({ rentFrom: null, rentTo: null });
  });

  it("searchHref_rents_betweenWardsAndSort", () => {
    expect(
      searchHref({ province: "48", wards: ["20242", "20194"], rentFrom: 5_000_000, rentTo: 8_000_000, order: "rent-asc", page: 2 }),
    ).toBe("/rentals/long-term?province=48&ward=20194&ward=20242&rent-from=5000000&rent-to=8000000&sort=rent-asc&page=2");
    expect(searchHref({ rentTo: 2_000_000 })).toBe("/rentals/long-term?rent-to=2000000");
    expect(searchHref({ rentFrom: null, rentTo: null, order: "rent-desc" })).toBe("/rentals/long-term?sort=rent-desc");
    const applied = { province: { code: "48" }, wards: [], rentFrom: 5_000_000, rentTo: null, order: "latest" as const, page: 4 };
    expect(appliedHref(applied)).toBe("/rentals/long-term?province=48&rent-from=5000000");
    expect(appliedHref(applied, { page: 4, order: "rent-asc" })).toBe(
      "/rentals/long-term?province=48&rent-from=5000000&sort=rent-asc&page=4",
    );
  });

  it("toListQuery_rents_asApplied", () => {
    expect(
      toListQuery({ province: { code: "48" }, wards: [{ code: "20194" }], rentFrom: 5_000_000, rentTo: 8_000_000, order: "rent-asc", page: 1 }),
    ).toEqual({ page: 1, province: "48", ward: ["20194"], rentFrom: 5_000_000, rentTo: 8_000_000, sort: "RENT_ASC" });
    expect(toListQuery({ province: null, wards: [], rentFrom: null, rentTo: 2_000_000, order: "latest", page: 3 })).toEqual({
      page: 3,
      rentTo: 2_000_000,
    });
    // Absent when null: neither name is sent.
    const query = toListQuery({ province: null, wards: [], ...NO_RENT, order: "latest", page: 1 });
    expect(Object.keys(query)).toEqual(["page"]);
  });

  it("searchHref_rentZero_keptAsValue", () => {
    const raw = parseSearchQuery("rent-from=0&rent-to=000");
    expect(raw).toMatchObject({ rentFrom: 0, rentTo: 0 });
    expect(searchHref({ rentFrom: 0, rentTo: 0 })).toBe("/rentals/long-term?rent-from=0&rent-to=0");
    const applied = { province: null, wards: [], rentFrom: 0, rentTo: null, order: "latest" as const, page: 1 };
    expect(appliedHref(applied)).toBe("/rentals/long-term?rent-from=0");
    expect(toListQuery(applied)).toEqual({ page: 1, rentFrom: 0 });
    expect(rentApplied(applied)).toBe(true);
    expect(rentApplied({ rentFrom: null, rentTo: 0 })).toBe(true);
    expect(rentApplied(NO_RENT)).toBe(false);
  });
});
