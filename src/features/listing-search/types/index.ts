import type { Messages, createTranslator } from "next-intl";

import type { components, paths } from "@/api/generated/schema";

/** The anonymous list answer (GET /api/v1/public/listings, listPublicListings): one page of cards and the count. */
export type PublicListingList = components["schemas"]["ListingPublicList"];

/** One card of the list (BR-7): no codes of the place, no photo in this slice (E07S13-D6, D18). */
export type PublicListingCard = components["schemas"]["ListingPublicCard"];

/** What the list read gives: a usable answer, or one failure for every other outcome (E07S13-D4, AC-6). */
export type PublicListingsResult = { kind: "ok"; list: PublicListingList } | { kind: "failed" };

/** The query of the list read: `page`, and the place filters and order of listing-search E07-S8 (spec 4.1). */
export type PublicListingQuery = NonNullable<paths["/api/v1/public/listings"]["get"]["parameters"]["query"]>;

/**
 * One province of the public catalog (GET /api/v1/public/provinces), with its code and name: the catalog reads keep
 * only entries that have both (E07-S8 spec 3.3), so they are typed present.
 */
export type PublicProvince = Required<components["schemas"]["ProvinceResponse"]>;

/** One ward of a province (GET /api/v1/public/provinces/{code}/wards), code, name and kind present after the check. */
export type PublicWard = Required<components["schemas"]["WardResponse"]>;

/** What a catalog read gives: the usable list, in the catalog's order, or one failure for every other outcome. */
export type CatalogResult<T> = { kind: "ok"; items: T[] } | { kind: "failed" };

/**
 * The catalog one page read (listing-search E07-S9 spec 3.5, 3.8; E07S9-D12, P6): every province, and the ward lists
 * that were read, by province code. The home load, the options of "Khu vực" and the card's place read it.
 */
export type PlaceCatalog = {
  provinces: readonly PublicProvince[];
  wardsByProvince: ReadonlyMap<string, readonly PublicWard[]>;
};

/** The translator of the `ListingSearch` messages, as `getTranslations("ListingSearch")` and `createTranslator` give it. */
export type ListingSearchTranslate = ReturnType<typeof createTranslator<Messages, "ListingSearch">>;
