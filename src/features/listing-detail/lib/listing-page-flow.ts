import type { ListingLookupResult, ListingPageOutcome } from "../types";

import { canonicalSegment, listingPath, parseListingSegment } from "./listing-path-state";

/**
 * What a listing page answers, in the order of listing-detail E07-S1 spec E07S1-D11: the switch off, then a segment
 * without a code, answer "not found" with no lookup; a listing the lookup does not find answers "not found" whatever
 * the words (never a redirect first); another segment than the canonical one redirects to it; else the page shows.
 * It takes only the switch, the segment and the lookup; a failed lookup rejects as it is.
 */
export async function decideListingPage(input: {
  enabled: boolean;
  segment: string;
  lookup: (code: string) => Promise<ListingLookupResult>;
}): Promise<ListingPageOutcome> {
  if (!input.enabled) return { kind: "not-found" };
  const code = parseListingSegment(input.segment);
  if (code === null) return { kind: "not-found" };
  const result = await input.lookup(code);
  if (result.kind === "not-found") return { kind: "not-found" };
  if (input.segment !== canonicalSegment(result.listing)) {
    return { kind: "redirect", path: listingPath(result.listing) };
  }
  return { kind: "show", listing: result.listing };
}
