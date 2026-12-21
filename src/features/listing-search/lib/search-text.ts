import type { ListingDetailTranslate } from "@/features/listing-detail";

import type { ListingSearchTranslate, PublicProvince, PublicWard } from "../types";

import type { SearchOrder } from "./search-state";

// The texts of the search page (listing-search E07-S8 spec 3.4, 6.2): the main title, the ward with its kind, the
// order names and the chips' accessible names.

/** A ward with its kind, as the cards write it: "Phường Hải Châu" (`ListingDetail.ward`, `wardTypes`). */
export function wardText(ward: PublicWard, t: ListingDetailTranslate): string {
  return t("ward", { kind: t(`wardTypes.${ward.type}`), name: ward.name });
}

/**
 * The main title (BR-8): one province and no ward, "Tin cho thuê dài hạn tại {tỉnh}"; one province and one ward,
 * "Tin cho thuê dài hạn tại {phường kèm loại}, {tỉnh}"; every other case, "Tin cho thuê dài hạn".
 */
export function searchTitle(
  province: PublicProvince | null,
  wards: readonly PublicWard[],
  s: ListingSearchTranslate,
  t: ListingDetailTranslate,
): string {
  if (province && wards.length === 0) return s("search.titleProvince", { province: province.name });
  if (province && wards.length === 1) {
    return s("search.titleWard", { ward: wardText(wards[0], t), province: province.name });
  }
  return s("search.title");
}

/** The name of an order, as the order form and BR-4 write it. */
export function orderName(order: SearchOrder, s: ListingSearchTranslate): string {
  if (order === "rent-asc") return s("search.sortRentAsc");
  if (order === "rent-desc") return s("search.sortRentDesc");
  return s("search.sortLatest");
}

/** The accessible name of a chip's link, which removes that filter: "Bỏ bộ lọc {label}". */
export function chipRemoveLabel(label: string, s: ListingSearchTranslate): string {
  return s("search.remove", { label });
}
