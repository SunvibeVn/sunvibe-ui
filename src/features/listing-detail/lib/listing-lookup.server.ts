import "server-only";

import { cacheLife, cacheTag } from "next/cache";

import { readPublicListing } from "../services/public-listing-api";
import type { ListingLookupResult } from "../types";

/**
 * One stored lookup per canonical upper-case code (listing-detail E07-S1 spec E07S1-D9, ADR-012 decision 5): tagged
 * `listing-<CODE>` and `listings`, kept 15 minutes and at most 60. Found and not found are both stored; a failed read
 * throws, and a thrown error is never stored, so the next request reads the API again.
 */
export async function lookupListing(code: string): Promise<ListingLookupResult> {
  "use cache";
  cacheTag(`listing-${code}`, "listings");
  cacheLife({ revalidate: 900, expire: 3600 });
  return readPublicListing(code);
}
