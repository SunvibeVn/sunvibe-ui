import { describe, expect, it } from "vitest";

import { homeRetryHref } from "./home-listings-state";

// The home list's retry link (listing-search E07-S13 spec E07S13-D4 "retry link"; AC-5, AC-6). The page and its
// address moved with the filters into home-search-state.test.ts (listing-search E07-S9 spec 6.1, U4), every row kept.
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
