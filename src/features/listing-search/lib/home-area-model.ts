import type { ListingDetailTranslate } from "@/features/listing-detail";

import type { ListingSearchTranslate, PlaceCatalog } from "../types";

import type { HomeArea, HomeSearch, RawHomeSearch } from "./home-search-state";
import { wardText } from "./search-text";

// The box "Khu vực" of the home form and the area a home address applies (listing-search E07-S9 spec 3.1, 3.2; BR-3,
// BR-20; E07S9-D8, D9, P6). The form and the list each ask these pure functions, so both read one catalog the same way.

/** A group of options; `label` null when the catalog holds one province, whose wards stand with no group. */
export type HomeAreaGroup = { label: string | null; options: { value: string; label: string }[] };

/** The value of an area in the box: "ward:20194", "province:48", or "" for none. */
export function areaValue(area: HomeArea | null): string {
  return area ? `${area.kind}:${area.code}` : "";
}

/**
 * The options of "Khu vực" after its empty option (spec 3.2): every ward of the catalog in its order with its kind
 * ("Phường Hải Châu"), no counts. With two provinces or more, one group a province, in the catalog's order, whose first
 * option is "Cả {tỉnh/thành}", then its wards.
 */
export function homeAreaOptions(catalog: PlaceCatalog, s: ListingSearchTranslate, t: ListingDetailTranslate): HomeAreaGroup[] {
  const several = catalog.provinces.length > 1;
  return catalog.provinces.map((province) => {
    const wards = (catalog.wardsByProvince.get(province.code) ?? []).map((ward) => ({
      value: areaValue({ kind: "ward", code: ward.code }),
      label: wardText(ward, t),
    }));
    if (!several) return { label: null, options: wards };
    const whole = { value: areaValue({ kind: "province", code: province.code }), label: s("homeForm.areaProvince", { province: province.name }) };
    return { label: province.name, options: [whole, ...wards] };
  });
}

/**
 * The applied area (spec 3.1): the first value, in address order over both names, that the box offers. A ward is
 * offered when a ward list of the catalog holds it, and it gives the province of that list; a province only when the
 * box offers its "Cả {tỉnh/thành}", that is with two provinces or more. Null with none.
 */
export function appliedArea(areas: readonly HomeArea[], catalog: PlaceCatalog): HomeSearch["area"] {
  const wardProvince = new Map<string, string>();
  for (const province of catalog.provinces) {
    for (const ward of catalog.wardsByProvince.get(province.code) ?? []) {
      if (!wardProvince.has(ward.code)) wardProvince.set(ward.code, province.code);
    }
  }
  const wholeProvinces = new Set(catalog.provinces.length > 1 ? catalog.provinces.map(({ code }) => code) : []);
  for (const area of areas) {
    const provinceCode = area.kind === "ward" ? wardProvince.get(area.code) : wholeProvinces.has(area.code) ? area.code : undefined;
    if (provinceCode !== undefined) return { kind: area.kind, code: area.code, provinceCode };
  }
  return null;
}

/** A home address as applied over the catalog: its area, and its range, order and page as read. */
export function appliedHomeSearch(raw: RawHomeSearch, catalog: PlaceCatalog): HomeSearch {
  return { area: appliedArea(raw.areas, catalog), range: raw.range, order: raw.order, page: raw.page };
}
