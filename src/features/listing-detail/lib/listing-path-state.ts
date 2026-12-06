import type { PublicListing } from "../types";

/** A listing code at the end of a segment, in either case (the API's alphabet: no I, O, 0 or 1). */
const CODE_AT_END = /^td-[2-9a-hj-np-z]{4}-[2-9a-hj-np-z]{4}$/i;
const CODE_LENGTH = 12;

/**
 * The code of a listing page's segment, in upper case, or null when the segment holds none (listing-detail E07-S1 spec
 * E07S1-D11 (2)): the code is the segment's last 12 characters, and the segment is exactly them or has "-" just before
 * them. Read from the end, so the words before it, in any form, do not matter.
 */
export function parseListingSegment(segment: string): string | null {
  const tail = segment.slice(-CODE_LENGTH);
  if (!CODE_AT_END.test(tail)) return null;
  if (segment.length > CODE_LENGTH && segment.charAt(segment.length - CODE_LENGTH - 1) !== "-") return null;
  return tail.toUpperCase();
}

/** What the address of a listing page is made of: the detail's answer and the home list's card both hold it. */
type ListingAddress = Pick<PublicListing, "code" | "urlWords">;

/** `<urlWords>-<code in lower case>`, or the code alone when the answer has no words (E07S1-D11 (4), DP-19). */
export function canonicalSegment(listing: ListingAddress): string {
  const code = listing.code.toLowerCase();
  return listing.urlWords ? `${listing.urlWords}-${code}` : code;
}

/** The canonical address of a listing page. */
export function listingPath(listing: ListingAddress): string {
  return `/properties/${canonicalSegment(listing)}`;
}
