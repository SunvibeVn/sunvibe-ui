import { describe, expect, it } from "vitest";

import { homePageHref, homeRetryHref, parseHomePage } from "./home-listings-state";

// The home list's page and links (listing-search E07-S13 spec E07S13-D2 as revised, E07S13-D4 "retry link"; AC-3,
// AC-5, AC-6, AC-10).
describe("parseHomePage", () => {
  it("parseHomePage_firstValidValue_eachCaseOfD2", () => {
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
      expect(parseHomePage(value), JSON.stringify(value)?.slice(0, 40)).toBe(page);
    }
  });
});

describe("homePageHref", () => {
  it("homePageHref_pageOneAndN_onlyPage", () => {
    expect(homePageHref(1)).toBe("/#home-listings");
    expect(homePageHref(2)).toBe("/?page=2#home-listings");
    expect(homePageHref(50)).toBe("/?page=50#home-listings");
  });
});

describe("homeRetryHref", () => {
  it("homeRetryHref_queryKeptNoFragment", () => {
    const cases: Array<[Record<string, string | string[] | undefined>, string]> = [
      [{}, "/"],
      [{ page: undefined }, "/"],
      [{ type: "APARTMENT", page: ["2", "x"] }, "/?type=APARTMENT&page=2&page=x"],
      [{ type: "APARTMENT", area: "x" }, "/?type=APARTMENT&area=x"],
      [{ q: "a#b" }, "/?q=a%23b"],
      [{ "a#": "b c" }, "/?a%23=b+c"],
      [{ page: "02" }, "/?page=02"],
    ];
    for (const [query, href] of cases) {
      const retry = homeRetryHref(query);
      expect(retry, href).toBe(href);
      expect(retry, href).not.toContain("#");
    }
  });
});
