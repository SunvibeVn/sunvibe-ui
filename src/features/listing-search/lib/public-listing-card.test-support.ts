import type { PublicListingCard, PublicListingList } from "../types";

/**
 * One card as the list answers it (listing-search E07-S13 spec section 3), typed by the generated client, so a field it
 * lacks fails the typecheck. Its values are the detail's shown listing (listing-detail public-listing.test-support.ts),
 * so the texts match the detail page's.
 */
export const PUBLIC_LISTING_CARD: PublicListingCard = {
  code: "TD-2222-2222",
  urlWords: "can-ho-chung-cu-2-phong-ngu-phuong-hai-chau",
  propertyType: "APARTMENT",
  provinceName: "Đà Nẵng",
  wardName: "Hải Châu",
  wardType: "WARD",
  bedrooms: 2,
  bathrooms: 1,
  areaSqm: 65,
  monthlyRent: { amount: 8_000_000, currency: "VND", unit: "MONTH" },
  mandatoryFees: [{ name: "Tiền điện", basis: "AMOUNT", amount: 3500, currency: "VND", chargeUnit: "PER_KWH" }],
  title: "Căn hộ gần sông Hàn, ban công rộng",
  lastConfirmedOn: "2026-12-03",
  noSharedLandlord: false,
  flexibleHours: false,
  petsAllowed: false,
};

/** `count` cards of distinct valid codes (TD-2A22-2222, TD-2B22-2222, ...), each with its own title. */
export function cards(count: number): PublicListingCard[] {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: count }, (_, index) => ({
    ...PUBLIC_LISTING_CARD,
    code: `TD-2${letters[index]}22-2222`,
    title: `Tin số ${index + 1}`,
  }));
}

/** A list answer: the given cards, their number as the count, nothing more unless overridden. */
export function listOf(items: PublicListingCard[], overrides: Partial<PublicListingList> = {}): PublicListingList {
  return { cards: items, count: items.length, countCapped: false, hasNext: false, ...overrides };
}
