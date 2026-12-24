import { describe, expect, it, vi } from "vitest";

import { type HomeStepDeps, clearHome, openHomePage, searchHome, sortHome } from "./home-search-flow";
import type { HomeSearch } from "./home-search-state";

// The five steps of the home page (listing-search E07-S9 spec 3.3; BR-15, BR-20; E07S9-D7, D10): each navigates once,
// to an address of `/` without a fragment, built from the applied search, the form's values and, while a step waits,
// the order of the search that step sent.
function form(entries: Array<[string, string]>): FormData {
  const data = new FormData();
  for (const [name, value] of entries) data.append(name, value);
  return data;
}

/** A ward of Đà Nẵng and the second range, in the rent-ascending order, on page 3. */
const APPLIED: HomeSearch = { area: { kind: "ward", code: "20194", provinceCode: "48" }, range: "range2", order: "rent-asc", page: 3 };

function deps(navigate: HomeStepDeps["navigate"], sent: string | null = null, applied: HomeSearch = APPLIED): HomeStepDeps {
  return { applied, sent, navigate };
}

describe("home-search-flow", () => {
  it("homeSteps_eachStep_itsAddress", () => {
    const navigate = vi.fn();

    // "Tìm kiếm": the two boxes' values, the order in use, page 1.
    searchHome(form([["area", "ward:20242"], ["range", "range4"]]), deps(navigate));
    // Empty boxes, or values that are none of the options: nothing of them in the address.
    searchHome(form([["area", ""], ["range", ""]]), deps(navigate));
    searchHome(form([["area", "district:9"], ["range", "range9"]]), deps(navigate, null, { ...APPLIED, order: "latest" }));
    // A whole province.
    searchHome(form([["area", "province:01"], ["range", "range1"]]), deps(navigate));
    // "Sắp xếp:": the applied area and range, the new order, page 1; any other value is the default order.
    sortHome(form([["sort", "rent-desc"]]), deps(navigate));
    sortHome(form([["sort", ""]]), deps(navigate));
    sortHome(form([["sort", "PRICE"]]), deps(navigate));
    // A page button: the applied search at that page.
    openHomePage(7, deps(navigate));
    // "Xóa bộ lọc": the home page alone.
    clearHome(deps(navigate));
    // "Về trang đầu": the applied search at page 1.
    openHomePage(1, deps(navigate));

    expect(navigate.mock.calls).toEqual([
      ["/?ward=20242&rent-from=12000000&sort=rent-asc"],
      ["/?sort=rent-asc"],
      ["/"],
      ["/?province=01&rent-to=4999999&sort=rent-asc"],
      ["/?ward=20194&rent-from=5000000&rent-to=7999999&sort=rent-desc"],
      ["/?ward=20194&rent-from=5000000&rent-to=7999999"],
      ["/?ward=20194&rent-from=5000000&rent-to=7999999"],
      ["/?ward=20194&rent-from=5000000&rent-to=7999999&sort=rent-asc&page=7"],
      ["/"],
      ["/?ward=20194&rent-from=5000000&rent-to=7999999&sort=rent-asc"],
    ]);

    // "Tìm kiếm" while another step waits: the order that step sent, not the order on the screen. After a sort, the
    // order just chosen; after "Xóa bộ lọc", the default one.
    navigate.mockClear();
    searchHome(form([["area", "ward:20242"], ["range", ""]]), deps(navigate, "/?ward=20194&rent-from=5000000&rent-to=7999999&sort=rent-desc"));
    searchHome(form([["area", ""], ["range", "range3"]]), deps(navigate, "/"));
    // A page sent: its order, page 1.
    searchHome(form([["area", ""], ["range", ""]]), deps(navigate, "/?sort=rent-desc&page=4", { ...APPLIED, order: "latest" }));
    expect(navigate.mock.calls).toEqual([
      ["/?ward=20242&sort=rent-desc"],
      ["/?rent-from=8000000&rent-to=11999999"],
      ["/?sort=rent-desc"],
    ]);
  });

  it("sortHome_whileASearchWaits_itsAreaAndRange", () => {
    // An order chosen before the page's scripts ran can be carried out after a "Tìm kiếm" pressed as early.
    const navigate = vi.fn();
    sortHome(form([["sort", "rent-desc"]]), deps(navigate, "/?ward=20242&rent-from=12000000&page=2"));
    sortHome(form([["sort", "rent-desc"]]), deps(navigate, "/?province=01"));
    sortHome(form([["sort", "rent-desc"]]), deps(navigate, "/"));
    expect(navigate.mock.calls).toEqual([
      ["/?ward=20242&rent-from=12000000&sort=rent-desc"],
      ["/?province=01&sort=rent-desc"],
      ["/?sort=rent-desc"],
    ]);
  });
});
