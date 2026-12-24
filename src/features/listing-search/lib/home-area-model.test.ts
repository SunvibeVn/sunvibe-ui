import { describe, expect, it } from "vitest";

import type { PlaceCatalog, PublicWard } from "../types";

import { appliedArea, appliedHomeSearch, areaValue, homeAreaOptions } from "./home-area-model";
import { DA_NANG, HAI_CHAU, HA_NOI, HOA_VANG, SON_TRA, s, t } from "./search-place.test-support";

// The options of "Khu vực" and the applied area of a home address (listing-search E07-S9 spec 3.1, 3.2; BR-3, BR-20;
// E07S9-D8, D9, P6; S9-AC-29, S9-AC-30).
const BA_DINH: PublicWard = { code: "00004", name: "Ba Đình", type: "WARD" };
const HOAN_KIEM: PublicWard = { code: "00070", name: "Hoàn Kiếm", type: "WARD" };

const ONE: PlaceCatalog = { provinces: [DA_NANG], wardsByProvince: new Map([["48", [HAI_CHAU, SON_TRA, HOA_VANG]]]) };
const TWO: PlaceCatalog = {
  provinces: [DA_NANG, HA_NOI],
  wardsByProvince: new Map([
    ["48", [HAI_CHAU, HOA_VANG]],
    ["01", [BA_DINH, HOAN_KIEM]],
  ]),
};

describe("homeAreaOptions", () => {
  it("homeAreaOptions_oneProvince_wardsWithKind", () => {
    expect(homeAreaOptions(ONE, s, t)).toEqual([
      {
        label: null,
        options: [
          { value: "ward:20194", label: "Phường Hải Châu" },
          { value: "ward:20242", label: "Phường Sơn Trà" },
          { value: "ward:20308", label: "Xã Hòa Vang" },
        ],
      },
    ]);
  });

  it("homeAreaOptions_twoProvinces_groupsWithWholeProvince", () => {
    expect(homeAreaOptions(TWO, s, t)).toEqual([
      {
        label: "Đà Nẵng",
        options: [
          { value: "province:48", label: "Cả Đà Nẵng" },
          { value: "ward:20194", label: "Phường Hải Châu" },
          { value: "ward:20308", label: "Xã Hòa Vang" },
        ],
      },
      {
        label: "Hà Nội",
        options: [
          { value: "province:01", label: "Cả Hà Nội" },
          { value: "ward:00004", label: "Phường Ba Đình" },
          { value: "ward:00070", label: "Phường Hoàn Kiếm" },
        ],
      },
    ]);
  });
});

describe("areaValue", () => {
  it("areaValue_kindAndCode", () => {
    expect(areaValue({ kind: "ward", code: "20194" })).toBe("ward:20194");
    expect(areaValue({ kind: "province", code: "48" })).toBe("province:48");
    expect(areaValue(null)).toBe("");
  });
});

describe("appliedArea", () => {
  it("appliedArea_firstOfferedValue", () => {
    // A ward the catalog holds gives its province.
    expect(appliedArea([{ kind: "ward", code: "20194" }], ONE)).toEqual({ kind: "ward", code: "20194", provinceCode: "48" });
    expect(appliedArea([{ kind: "ward", code: "00070" }], TWO)).toEqual({ kind: "ward", code: "00070", provinceCode: "01" });
    // An unknown code is skipped for the next value, over both names.
    expect(
      appliedArea(
        [
          { kind: "ward", code: "99999" },
          { kind: "province", code: "77" },
          { kind: "ward", code: "20242" },
        ],
        ONE,
      ),
    ).toEqual({ kind: "ward", code: "20242", provinceCode: "48" });
    // A province counts only with two provinces, when the box offers "Cả {tỉnh/thành}".
    expect(appliedArea([{ kind: "province", code: "48" }], ONE)).toBeNull();
    expect(
      appliedArea(
        [
          { kind: "province", code: "48" },
          { kind: "ward", code: "20194" },
        ],
        ONE,
      ),
    ).toEqual({ kind: "ward", code: "20194", provinceCode: "48" });
    expect(
      appliedArea(
        [
          { kind: "province", code: "01" },
          { kind: "ward", code: "20194" },
        ],
        TWO,
      ),
    ).toEqual({ kind: "province", code: "01", provinceCode: "01" });
    // Nothing offered: no area.
    expect(appliedArea([], TWO)).toBeNull();
    expect(appliedArea([{ kind: "ward", code: "48" }, { kind: "province", code: "20194" }], TWO)).toBeNull();
  });

  it("appliedHomeSearch_areaFromCatalog_restAsRead", () => {
    expect(
      appliedHomeSearch({ areas: [{ kind: "ward", code: "20308" }], range: "range3", order: "rent-asc", page: 4 }, ONE),
    ).toEqual({ area: { kind: "ward", code: "20308", provinceCode: "48" }, range: "range3", order: "rent-asc", page: 4 });
    expect(appliedHomeSearch({ areas: [{ kind: "ward", code: "1" }], range: null, order: "latest", page: 1 }, ONE)).toEqual({
      area: null,
      range: null,
      order: "latest",
      page: 1,
    });
  });
});
