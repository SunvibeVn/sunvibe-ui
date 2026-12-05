import type { components } from "@/api/generated/schema";

/**
 * The anonymous answer of one shown listing (GET /api/v1/public/listings/{code}). Not named `ListingDetail`: the staff
 * schema of listing-publish holds that name (listing-detail E07-S1 spec E07S1-D16).
 */
export type PublicListing = components["schemas"]["ListingPublic"];

/** What the read and the cached lookup answer; a failure throws instead (E07S1-D9, E07S1-D10). */
export type ListingLookupResult = { kind: "found"; listing: PublicListing } | { kind: "not-found" };

/** What a listing page does with a request (E07S1-D11). */
export type ListingPageOutcome =
  | { kind: "not-found" }
  | { kind: "redirect"; path: string }
  | { kind: "show"; listing: PublicListing };
