import { type ListingDetailTranslate, listingPath } from "@/features/listing-detail";

import type { ListingSearchTranslate, PlaceCatalog, PublicListingCard } from "../types";

import { cardPlace } from "./card-place-text";
import { cardRent } from "./rent-text";

/** What one card of both lists shows, in BR-7's order (listing-search E07-S9 spec 3.8; E07S9-D12, D13). */
export type ListingCardModel = {
  /** The listing's canonical address, as the detail builds it: the three links of the card. */
  href: string;
  /** "TD-XXXX-XXXX". */
  code: string;
  /** As the listing holds it; the card cuts it on one line, its full text in `title`. */
  title: string;
  /** "Hải Châu", "Hải Châu, Đà Nẵng", "Xã Hòa Vang"; null without a place (card-place-text.ts). */
  place: string | null;
  /** "65 m²", "2 phòng ngủ", "1 phòng tắm", each with its icon; a missing one is left out. */
  figures: { icon: "area" | "bed" | "bath"; text: string }[];
  /** The living conditions chosen in the live version, in BR-7's order; none chosen, none. */
  conditions: string[];
  /** "7,500,000": every digit, a comma between groups of three; the card writes "vnd/tháng" after it. */
  rent: string;
};

/** An area as the detail writes it: "65", "32,5". */
const AREA = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });

/** A figure the answer holds; the type says always, a field that is missing all the same is left out. */
const present = (value: unknown): value is number => typeof value === "number";

/**
 * A card of the list answer as both lists show it (listing-search E07-S9 spec 3.8; US-7, BR-7). No fee, no date, no
 * property type, nothing of the deposit, the term or the description: the card shows only these parts. A card whose
 * rent cannot be written throws, so the list shows its failure instead (E07S13-D4).
 */
export function listingCardModel(
  card: PublicListingCard,
  catalog: PlaceCatalog,
  s: ListingSearchTranslate,
  t: ListingDetailTranslate,
): ListingCardModel {
  const figures: ListingCardModel["figures"] = [];
  if (present(card.areaSqm)) figures.push({ icon: "area", text: s("card.area", { area: AREA.format(card.areaSqm) }) });
  if (present(card.bedrooms)) figures.push({ icon: "bed", text: s("card.bedrooms", { count: card.bedrooms }) });
  if (present(card.bathrooms)) figures.push({ icon: "bath", text: s("card.bathrooms", { count: card.bathrooms }) });
  const conditions = [
    card.noSharedLandlord === true ? s("card.noSharedLandlord") : null,
    card.flexibleHours === true ? s("card.flexibleHours") : null,
    card.petsAllowed === true ? s("card.petsAllowed") : null,
  ].filter((condition): condition is string => condition !== null);
  return {
    href: listingPath(card),
    code: card.code,
    title: card.title,
    place: cardPlace(card, catalog, t),
    figures,
    conditions,
    rent: cardRent(card.monthlyRent.amount),
  };
}
