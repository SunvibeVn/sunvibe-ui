import type { ListingDetailTranslate } from "@/features/listing-detail";

import type { PlaceCatalog, PublicListingCard } from "../types";

/**
 * The place of a card (listing-search E07-S9 spec 3.8 point 2; BR-7; E07S9-D12, P6): the ward's name; ", {province}"
 * after it once the catalog holds two provinces or more; the kind first ("Xã Hòa Vang") when another unit of the same
 * province has the same name. A province the catalog does not hold gives the ward's name alone, without a province or
 * a kind, and asks for no read. Null without a place. The text keeps its case: the card's capitals are CSS.
 */
export function cardPlace(card: PublicListingCard, catalog: PlaceCatalog, t: ListingDetailTranslate): string | null {
  const { wardName, wardType, provinceName } = card;
  if (wardName === null) return null;
  const province = catalog.provinces.find(({ name }) => name === provinceName);
  if (!province) return wardName;
  const sameName = (catalog.wardsByProvince.get(province.code) ?? []).filter(({ name }) => name === wardName);
  const ward = sameName.length > 1 && wardType !== null ? t("ward", { kind: t(`wardTypes.${wardType}`), name: wardName }) : wardName;
  return catalog.provinces.length > 1 ? t("place", { ward, province: province.name }) : ward;
}
