import type { Messages, createTranslator } from "next-intl";

import type { components } from "@/api/generated/schema";

/** The anonymous list answer (GET /api/v1/public/listings, listPublicListings): one page of cards and the count. */
export type PublicListingList = components["schemas"]["ListingPublicList"];

/** One card of the list (BR-7): no codes of the place, no photo in this slice (E07S13-D6, D18). */
export type PublicListingCard = components["schemas"]["ListingPublicCard"];

/** What the list read gives: a usable answer, or one failure for every other outcome (E07S13-D4, AC-6). */
export type PublicListingsResult = { kind: "ok"; list: PublicListingList } | { kind: "failed" };

/** The translator of the `ListingSearch` messages, as `getTranslations("ListingSearch")` and `createTranslator` give it. */
export type ListingSearchTranslate = ReturnType<typeof createTranslator<Messages, "ListingSearch">>;
