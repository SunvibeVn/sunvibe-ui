import { describe, expect, it } from "vitest";

import {
  HOME_RANGES,
  type HomeRange,
  type HomeSearch,
  boxesKey,
  homeHref,
  homeListQuery,
  parseHomeSearch,
  shownBoxes,
} from "./home-search-state";
import { DA_NANG, HAI_CHAU, appliedOf } from "./search-place.test-support";
import { queryTextOf, toListQuery } from "./search-state";

// The home page's address (listing-search E07-S9 spec 3.1, 3.5; BR-3, BR-15, BR-20; E07S9-D8, P8): what is read from it,
// the four ranges, the addresses the page builds and the list query of a home search.
const NOTHING = { areas: [], range: null, order: "latest", page: 1 };

describe("parseHomeSearch", () => {
  // The table of home-listings-state.test.ts:8 (E07S13-D2 as revised), every row, asked through the query text.
  it("parseHomeSearch_page_eachCaseOfE07S13D2", () => {
    const cases: Array<[string | string[] | undefined, number]> = [
      ["2", 2],
      ["02", 2],
      ["0050", 50],
      ["50", 50],
      ["7", 7],
      [["abc", "3"], 3],
      [["3", "4"], 3],
      [["51", "0", "7"], 7],
      [["abc", "02"], 2],
      [undefined, 1],
      ["", 1],
      ["0", 1],
      ["00", 1],
      ["51", 1],
      ["100", 1],
      ["-1", 1],
      ["+2", 1],
      ["1.5", 1],
      ["1e1", 1],
      [" 2", 1],
      ["abc", 1],
      [[], 1],
      [["abc", "x"], 1],
      ["9".repeat(10_000), 1],
    ];
    for (const [value, page] of cases) {
      expect(parseHomeSearch(queryTextOf({ page: value })).page, JSON.stringify(value)?.slice(0, 40)).toBe(page);
    }
  });

  it("parseHomeSearch_areasRangeAndOrder_read", () => {
    expect(parseHomeSearch("")).toEqual(NOTHING);
    // Both names, in address order, repeats kept: which one applies is the catalog's (home-area-model.ts).
    expect(parseHomeSearch("ward=20194&province=48&ward=20194").areas).toEqual([
      { kind: "ward", code: "20194" },
      { kind: "province", code: "48" },
      { kind: "ward", code: "20194" },
    ]);
    const ranges: Array<[string, HomeRange]> = [
      ["rent-to=4999999", "range1"],
      ["rent-from=5000000&rent-to=7999999", "range2"],
      ["rent-from=8000000&rent-to=11999999", "range3"],
      ["rent-from=12000000", "range4"],
      // Leading zeros are read, and the first valid value of each name counts.
      ["rent-from=x&rent-from=0005000000&rent-to=7999999&rent-to=1", "range2"],
    ];
    for (const [text, range] of ranges) expect(parseHomeSearch(text).range, text).toBe(range);
    expect(parseHomeSearch("sort=x&sort=rent-desc&sort=rent-asc").order).toBe("rent-desc");
  });

  it("parseHomeSearch_invalidValues_ignored", () => {
    const ignored = [
      // Half a range, an inverted one, an amount off the ranges, a range with a third end.
      "rent-from=5000000",
      "rent-to=7999999",
      "rent-from=7999999&rent-to=5000000",
      "rent-from=5000001&rent-to=7999999",
      "rent-from=0&rent-to=4999999",
      "rent-from=12000000&rent-to=99999999",
      "rent-from=-5000000&rent-to=7999999&rent-from=x",
      "rent-to=4999999.0",
      // An unknown order, codes outside the pattern.
      "sort=price",
      "sort=RENT_ASC",
      "ward=20.194",
      "province=4%208",
      "ward=",
      `ward=${"1".repeat(11)}`,
      // The old search card's four parameters, and any other.
      "type=APARTMENT&area=48&minPrice=1000000&maxPrice=9000000",
      "q=nha&district=1",
    ];
    for (const text of ignored) expect(parseHomeSearch(text), text).toEqual(NOTHING);

    // A valid part beside them applies.
    expect(
      parseHomeSearch("type=HOUSE&ward=20.194&ward=20194&rent-from=8000000&rent-to=11999999&sort=price&sort=rent-asc&page=x&page=3&area=x"),
    ).toEqual({ areas: [{ kind: "ward", code: "20194" }], range: "range3", order: "rent-asc", page: 3 });
  });
});

describe("HOME_RANGES", () => {
  it("homeRanges_boundaryRents_higherRangeOnly", () => {
    expect(HOME_RANGES).toEqual([
      { key: "range1", rentFrom: null, rentTo: 4_999_999 },
      { key: "range2", rentFrom: 5_000_000, rentTo: 7_999_999 },
      { key: "range3", rentFrom: 8_000_000, rentTo: 11_999_999 },
      { key: "range4", rentFrom: 12_000_000, rentTo: null },
    ]);
    const holding = (rent: number) =>
      HOME_RANGES.filter(({ rentFrom, rentTo }) => (rentFrom ?? 0) <= rent && rent <= (rentTo ?? Number.MAX_SAFE_INTEGER)).map(
        ({ key }) => key,
      );
    const cases: Array<[number, HomeRange[]]> = [
      [4_999_999, ["range1"]],
      [5_000_000, ["range2"]],
      [7_999_999, ["range2"]],
      [8_000_000, ["range3"]],
      [11_999_999, ["range3"]],
      [12_000_000, ["range4"]],
      [0, ["range1"]],
    ];
    for (const [rent, keys] of cases) expect(holding(rent), String(rent)).toEqual(keys);
  });
});

describe("homeHref", () => {
  it("homeHref_appliedOnly_order", () => {
    // The rows of home-listings-state.test.ts:42, without the fragment: links that need it add it.
    expect(homeHref({ area: null, range: null, order: "latest", page: 1 })).toBe("/");
    expect(homeHref({ area: null, range: null, order: "latest", page: 2 })).toBe("/?page=2");
    expect(homeHref({ area: null, range: null, order: "latest", page: 50 })).toBe("/?page=50");
    // The order of the names: the area, rent-from, rent-to, sort when not the default, page when not 1.
    expect(homeHref({ area: { kind: "ward", code: "20194" }, range: "range2", order: "rent-desc", page: 3 })).toBe(
      "/?ward=20194&rent-from=5000000&rent-to=7999999&sort=rent-desc&page=3",
    );
    expect(homeHref({ area: { kind: "province", code: "48" }, range: "range1", order: "latest", page: 1 })).toBe(
      "/?province=48&rent-to=4999999",
    );
    expect(homeHref({ area: null, range: "range4", order: "rent-asc", page: 1 })).toBe("/?rent-from=12000000&sort=rent-asc");
    expect(homeHref({ area: null, range: "range3", order: "latest", page: 1 })).toBe("/?rent-from=8000000&rent-to=11999999");
    // A ward carries no province in the address, even when its province is known.
    const applied = { kind: "ward", code: "20194", provinceCode: "48" } as const;
    expect(homeHref({ area: applied, range: null, order: "latest", page: 1 })).toBe("/?ward=20194");
    // What the page builds reads back as the same search.
    const search = { area: { kind: "ward", code: "20194" }, range: "range2", order: "rent-desc", page: 3 } as const;
    const href = homeHref(search);
    expect(href).not.toContain("#");
    expect(parseHomeSearch(new URL(href, "http://home.test").search.slice(1))).toEqual({
      areas: [search.area],
      range: search.range,
      order: search.order,
      page: search.page,
    });
  });
});

describe("homeListQuery", () => {
  it("homeListQuery_wardWithItsProvince_asTheSearchPageSends", () => {
    const ward = homeListQuery({ area: { kind: "ward", code: "20194", provinceCode: "48" }, range: "range2", order: "rent-desc", page: 3 });
    expect(ward).toEqual({ page: 3, province: "48", ward: ["20194"], rentFrom: 5_000_000, rentTo: 7_999_999, sort: "RENT_DESC" });
    expect(ward).toEqual(
      toListQuery(appliedOf({ province: DA_NANG, wards: [HAI_CHAU], rentFrom: 5_000_000, rentTo: 7_999_999, order: "rent-desc", page: 3 })),
    );

    const province = homeListQuery({ area: { kind: "province", code: "48", provinceCode: "48" }, range: "range4", order: "latest", page: 1 });
    expect(province).toEqual({ page: 1, province: "48", rentFrom: 12_000_000 });
    expect(province).toEqual(toListQuery(appliedOf({ province: DA_NANG, rentFrom: 12_000_000 })));

    const below = homeListQuery({ area: null, range: "range1", order: "rent-asc", page: 2 });
    expect(below).toEqual({ page: 2, rentTo: 4_999_999, sort: "RENT_ASC" });
    expect(below).toEqual(toListQuery(appliedOf({ rentTo: 4_999_999, order: "rent-asc", page: 2 })));

    // Nothing applied: `page` alone, as the unfiltered search page sends it (S8-AC-39).
    expect(homeListQuery({ area: null, range: null, order: "latest", page: 7 })).toEqual({ page: 7 });
  });
});

// The boxes of the home form (spec 3.2; E07S9-D11, P5): a pending choice is bound to the applied area and range it was
// made on; the boxes show it while those are the applied ones, else the applied values.
describe("shownBoxes", () => {
  it("shownBoxes_choiceOfAnotherSearch_appliedValues", () => {
    const applied: HomeSearch = { area: { kind: "ward", code: "20194", provinceCode: "48" }, range: "range2", order: "latest", page: 1 };
    const key = boxesKey(applied);

    // No choice: the applied values, as the box writes them; nothing applied: the empty options.
    expect(shownBoxes(null, applied)).toEqual({ area: "ward:20194", range: "range2" });
    expect(shownBoxes(null, { area: null, range: null, order: "rent-asc", page: 4 })).toEqual({ area: "", range: "" });
    expect(shownBoxes(null, { ...applied, area: { kind: "province", code: "48", provinceCode: "48" }, range: null })).toEqual({
      area: "province:48",
      range: "",
    });

    // A choice made on this search: shown, also after a sort or a page change (another order or page, the same boxes).
    const choice = { area: "ward:20242", range: "", madeOn: key };
    expect(shownBoxes(choice, applied)).toEqual({ area: "ward:20242", range: "" });
    expect(shownBoxes(choice, { ...applied, order: "rent-desc", page: 5 })).toEqual({ area: "ward:20242", range: "" });
    expect(boxesKey({ ...applied, order: "rent-desc", page: 5 })).toBe(key);

    // A choice made on another search: the applied values (another area, or another range).
    expect(shownBoxes(choice, { ...applied, area: null })).toEqual({ area: "", range: "range2" });
    expect(shownBoxes(choice, { ...applied, range: "range3" })).toEqual({ area: "ward:20194", range: "range3" });
    expect(shownBoxes(choice, { ...applied, area: { kind: "province", code: "20194", provinceCode: "20194" } })).toEqual({
      area: "province:20194",
      range: "range2",
    });
    expect(boxesKey({ ...applied, area: null })).not.toBe(key);
  });
});
