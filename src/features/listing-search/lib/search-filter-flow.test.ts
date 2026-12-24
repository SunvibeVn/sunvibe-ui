import { describe, expect, it, vi } from "vitest";

import { submitHomeSearch, submitSearchFilter } from "./search-filter-flow";

// The steps of the navigation forms (listing-search E07-S8 spec 3.2, 3.6, 6.4; E07S8-D18; S8-AC-16, S8-AC-33): the
// values checked one by one, a value that fails dropped and never shown, then one navigation to the canonical address of
// page 1. No request body, no API call, no error state.
function form(entries: Array<[string, string]>): FormData {
  const data = new FormData();
  for (const [name, value] of entries) data.append(name, value);
  return data;
}

describe("search-filter-flow", () => {
  it("submitSearchFilter_values_navigatesToCanonicalPageOne", () => {
    const navigate = vi.fn();

    const state = submitSearchFilter(
      form([
        ["province", "48"],
        ["wardsProvince", "48"],
        ["ward", "20242"],
        ["ward", "20194"],
        ["sort", "rent-desc"],
      ]),
      { navigate },
    );

    expect(state).toBeNull();
    expect(navigate.mock.calls).toEqual([["/rentals/long-term?province=48&ward=20194&ward=20242&sort=rent-desc"]]);

    // The order form sends the same fields with its select: the same filters at page 1, the new order.
    navigate.mockClear();
    submitSearchFilter(
      form([
        ["province", "48"],
        ["wardsProvince", "48"],
        ["ward", "20242"],
        ["sort", "rent-asc"],
      ]),
      { navigate },
    );
    expect(navigate.mock.calls).toEqual([["/rentals/long-term?province=48&ward=20242&sort=rent-asc"]]);

    // Another province chosen: the wards shown belong to the province before, so none is sent; the order stays.
    navigate.mockClear();
    submitSearchFilter(
      form([
        ["province", "01"],
        ["wardsProvince", "48"],
        ["ward", "20242"],
        ["sort", "rent-asc"],
      ]),
      { navigate },
    );
    expect(navigate.mock.calls).toEqual([["/rentals/long-term?province=01&sort=rent-asc"]]);

    // "Mọi tỉnh/thành" and the default order: the page of every listing.
    navigate.mockClear();
    submitSearchFilter(form([["province", ""], ["wardsProvince", "48"], ["ward", "20242"], ["sort", ""]]), { navigate });
    expect(navigate.mock.calls).toEqual([["/rentals/long-term"]]);
  });

  it("submitSearchFilter_invalidValues_droppedNotShown", () => {
    const navigate = vi.fn();
    const twelve = Array.from({ length: 12 }, (_, index): [string, string] => ["ward", `2020${index.toString(16)}`]);

    const state = submitSearchFilter(
      form([
        ["province", "4-8"],
        ["wardsProvince", "4-8"],
        ["ward", "20242"],
        ["sort", "PRICE"],
      ]),
      { navigate },
    );
    expect(state).toBeNull();
    expect(navigate.mock.calls).toEqual([["/rentals/long-term"]]);

    navigate.mockClear();
    submitSearchFilter(
      form([
        ["province", "48"],
        ["wardsProvince", "48"],
        ["ward", "20,242"],
        ["ward", ""],
        ["ward", "20194"],
        ["ward", "20194"],
        ...twelve,
        ["sort", "latest"],
      ]),
      { navigate },
    );
    // Each ward once, the invalid ones dropped, the first 10 valid ones kept (BR-6, E-13), in ascending code order.
    const kept = ["20194", ...twelve.slice(0, 9).map(([, code]) => code)].sort();
    expect(navigate.mock.calls).toEqual([[`/rentals/long-term?province=48&${kept.map((code) => `ward=${code}`).join("&")}`]]);
  });

  // listing-search E07-S9 spec 3.7 points 1 and 2 (E07S9-D6, P9): the typed amounts in the canonical address.
  it("submitSearchFilter_typedRents_canonicalAddress", () => {
    const navigate = vi.fn();

    submitSearchFilter(
      form([
        ["province", "48"],
        ["wardsProvince", "48"],
        ["ward", "20194"],
        ["rentFrom", "5.000.000"],
        ["rentTo", "8000000"],
        ["sort", "rent-asc"],
      ]),
      { navigate },
    );
    // A text that is no amount is left out; the other end stays.
    submitSearchFilter(form([["province", ""], ["rentFrom", "5tr"], ["rentTo", " 2 000 000 "]]), { navigate });
    // An inverted pair is sent as typed, so that the page says its sentence.
    submitSearchFilter(form([["rentFrom", "9.000.000"], ["rentTo", "1.000.000"]]), { navigate });
    // Empty fields, or fields that are absent: no rent.
    submitSearchFilter(form([["rentFrom", ""], ["rentTo", ""]]), { navigate });
    // A rent of 0 is a value.
    submitSearchFilter(form([["rentFrom", "0"]]), { navigate });

    expect(navigate.mock.calls).toEqual([
      ["/rentals/long-term?province=48&ward=20194&rent-from=5000000&rent-to=8000000&sort=rent-asc"],
      ["/rentals/long-term?rent-to=2000000"],
      ["/rentals/long-term?rent-from=9000000&rent-to=1000000"],
      ["/rentals/long-term"],
      ["/rentals/long-term?rent-from=0"],
    ]);
  });

  it("submitHomeSearch_placeOrNothing_canonicalTarget", () => {
    const navigate = vi.fn();

    expect(submitHomeSearch(form([["province", "48"], ["ward", "20242"]]), { navigate })).toBeNull();
    submitHomeSearch(form([["province", "48"], ["ward", ""]]), { navigate });
    submitHomeSearch(form([["province", "48"]]), { navigate });
    submitHomeSearch(form([["province", ""], ["ward", ""]]), { navigate });
    submitHomeSearch(form([]), { navigate });
    // A ward without a province, or a value outside the pattern: dropped.
    submitHomeSearch(form([["province", ""], ["ward", "20242"]]), { navigate });
    submitHomeSearch(form([["province", "48"], ["ward", "20 242"]]), { navigate });

    expect(navigate.mock.calls).toEqual([
      ["/rentals/long-term?province=48&ward=20242"],
      ["/rentals/long-term?province=48"],
      ["/rentals/long-term?province=48"],
      ["/rentals/long-term"],
      ["/rentals/long-term"],
      ["/rentals/long-term"],
      ["/rentals/long-term?province=48"],
    ]);
  });
});
