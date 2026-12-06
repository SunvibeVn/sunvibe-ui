import {
  type ListingDetailTranslate,
  areaText,
  feeSentenceText,
  listingPath,
  placeText,
  rentText,
  roomsText,
} from "@/features/listing-detail";
import { formatDate } from "@/lib/format/vietnam-time";

import type { ListingSearchTranslate, PublicListingCard } from "../types";

/** What one card of the home list shows, in the brief's order (listing-search BR-7, E07S13-D18). */
export type ListingCardModel = {
  /** The listing page, as the detail builds it. */
  href: string;
  /** "8.000.000 ₫/tháng". */
  rent: string;
  /** "Có phí bắt buộc khác" or "Không có phí bắt buộc khác", shown next to the rent. */
  feeSentence: string;
  /** As the listing holds it; the card cuts it after two lines. */
  title: string;
  /** "{type} · {kind} {ward}, {province}", each part only when the answer has it; null when it has none. */
  typeAndPlace: string | null;
  /** "2 phòng ngủ · 1 phòng tắm · 65 m²". */
  roomsAndArea: string;
  /** "Người cho thuê xác nhận còn trống ngày 03/12/2026"; null when the date does not read. */
  confirmedOrNull: string | null;
};

/** The parts of one line, between middle dots, as on the detail page. */
const SEPARATOR = " · ";

/**
 * A card of the list answer as the home list shows it (listing-search E07-S13 spec section 5, E07S13-D17, D18): the
 * detail's own texts for the type, place, rent, fees, rooms and area, so a listing reads the same on both pages. No
 * photo in this slice, and nothing of the deposit, the term, the description or the features.
 */
export function listingCardModel(
  card: PublicListingCard,
  t: ListingDetailTranslate,
  s: ListingSearchTranslate,
): ListingCardModel {
  const type = card.propertyType ? t(`propertyTypes.${card.propertyType}`) : null;
  const parts = [type, placeText(t, card)].filter((part): part is string => part !== null);
  const date = formatDate(card.lastConfirmedOn);
  return {
    href: listingPath(card),
    rent: rentText(t, card.monthlyRent),
    feeSentence: feeSentenceText(t, card.mandatoryFees),
    title: card.title,
    typeAndPlace: parts.length > 0 ? parts.join(SEPARATOR) : null,
    roomsAndArea: [
      roomsText(t, "bedrooms", card.bedrooms),
      roomsText(t, "bathrooms", card.bathrooms),
      areaText(t, card.areaSqm),
    ].join(SEPARATOR),
    confirmedOrNull: date ? s("card.confirmed", { date }) : null,
  };
}
