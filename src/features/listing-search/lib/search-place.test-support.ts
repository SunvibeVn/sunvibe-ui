import { createTranslator } from "next-intl";

import type { ListingDetailTranslate } from "@/features/listing-detail";
import vi from "@/i18n/messages/vi.json";

import type { ListingSearchTranslate, PublicProvince, PublicWard } from "../types";

import type { AppliedSearch } from "./search-page-flow";

// Places and translators of the search page's render tests (listing-search E07-S8): catalog entries as the catalog
// reads give them, in the vi messages the pages render.

export const s: ListingSearchTranslate = createTranslator({ locale: "vi", messages: vi, namespace: "ListingSearch" });
export const t: ListingDetailTranslate = createTranslator({ locale: "vi", messages: vi, namespace: "ListingDetail" });

export const DA_NANG: PublicProvince = { code: "48", name: "Đà Nẵng" };
export const HA_NOI: PublicProvince = { code: "01", name: "Hà Nội" };
export const HAI_CHAU: PublicWard = { code: "20194", name: "Hải Châu", type: "WARD" };
export const SON_TRA: PublicWard = { code: "20242", name: "Sơn Trà", type: "WARD" };
export const HOA_VANG: PublicWard = { code: "20308", name: "Hòa Vang", type: "COMMUNE" };
/** A second unit of Đà Nẵng with the name of `HOA_VANG`, of another kind (listing-search E07-S9 spec 3.8 point 2). */
export const HOA_VANG_WARD: PublicWard = { code: "20311", name: "Hòa Vang", type: "WARD" };

/** A search with no filter (no place, no rent), the default order, page 1, unless overridden. */
export function appliedOf(overrides: Partial<AppliedSearch> = {}): AppliedSearch {
  return { province: null, wards: [], rentFrom: null, rentTo: null, order: "latest", page: 1, ...overrides };
}
