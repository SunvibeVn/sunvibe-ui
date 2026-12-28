import type { ApiResult } from "@/features/auth/client";
import { containsSeparatedPhoneNumber } from "@/lib/text/phone-in-text";

import type { ListingCodeLookup, ListingCodeLookupListing } from "../types";

import { listingRowLines, type ListingRowLine } from "./listing-list-model";
import { listingHistoryPath, listingPath } from "./listing-model";
import { listingStateKey, type ListingStateKey } from "./listing-text";
import { assetTypeKey, type ListingKey } from "./revision-text";

/**
 * Which BR-16 line applies, named in English and never in its words (listing-detail US-12 AC-6, E07S15b-D14): the
 * read-back for a found listing that is shown, the general channel line for every other found listing and every miss.
 */
export type CallerLine = "readBack" | "channelLine";

/** The ward kind in English (E07S15b-D23); a kind the contract does not name reads "Another kind". */
export type WardKindKey =
  | "codeLookup.wardTypes.WARD"
  | "codeLookup.wardTypes.COMMUNE"
  | "codeLookup.wardTypes.SPECIAL_ZONE"
  | "codeLookup.wardTypes.OTHER";

/** The catalog's ward name as recorded, its kind and the province name, e.g. "Hải Châu (Ward), Thành phố Đà Nẵng". */
export type CodeLookupPlace = { ward: string; kindKey: WardKindKey; province: string };

/** A found listing as the result shows it (spec section 2.4), its texts as keys below `ListingPublish`. */
export type CodeLookupFound = {
  listingId: string;
  code: string;
  /** "Open listing" and "Open history": E06-S16a's listing page and its History section (E07S15b-D17). */
  href: string;
  historyHref: string;
  /** The property type's English label, or null for "Not recorded". */
  typeKey: ListingKey | null;
  /** Null for "Not recorded": the catalog does not hold the ward in the source's province, or no ward is known. */
  place: CodeLookupPlace | null;
  stateKey: ListingStateKey;
  shownKey: "list.shown" | "list.notShown";
  /** The lines under "Not shown", the list row's own (E07S15b-D4). */
  lines: ListingRowLine[];
  /** The current Sale's display name, or null for "None". */
  saleName: string | null;
  assignedToViewer: boolean;
};

/**
 * What one lookup answers (spec section 2.3), by kind, never by message: `found` and `noMatch` with the line that
 * applies; `ownerRequest`, which carries no line (ASSUMPTION A4); `hidden` for a session answer (signed out or
 * unavailable, which the session screens show); `failed` for anything else, 400 and 403 included, which is never a miss
 * and carries no line (E07S15b-D16).
 */
export type CodeLookupOutcome =
  | { kind: "found"; found: CodeLookupFound; callerLine: CallerLine }
  | { kind: "noMatch"; callerLine: "channelLine" }
  | { kind: "ownerRequest" }
  | { kind: "hidden" }
  | { kind: "failed" };

const WARD_KINDS: Readonly<Record<NonNullable<ListingCodeLookupListing["wardType"]>, WardKindKey>> = {
  WARD: "codeLookup.wardTypes.WARD",
  COMMUNE: "codeLookup.wardTypes.COMMUNE",
  SPECIAL_ZONE: "codeLookup.wardTypes.SPECIAL_ZONE",
};

function wardKindKey(code: string | null): WardKindKey {
  if (code === null || !Object.hasOwn(WARD_KINDS, code)) return "codeLookup.wardTypes.OTHER";
  return (WARD_KINDS as Readonly<Record<string, WardKindKey>>)[code];
}

function placeOf(listing: ListingCodeLookupListing): CodeLookupPlace | null {
  if (listing.wardName === null || listing.provinceName === null) return null;
  return { ward: listing.wardName, kindKey: wardKindKey(listing.wardType), province: listing.provinceName };
}

function foundOf(listing: ListingCodeLookupListing): CodeLookupFound {
  return {
    listingId: listing.listingId,
    code: listing.code,
    href: listingPath(listing.listingId),
    historyHref: listingHistoryPath(listing.listingId),
    typeKey: listing.propertyType === null ? null : assetTypeKey(listing.propertyType),
    place: placeOf(listing),
    stateKey: listingStateKey(listing.state),
    shownKey: listing.visible ? "list.shown" : "list.notShown",
    lines: listingRowLines(listing),
    saleName: listing.assignedSaleName,
    assignedToViewer: listing.assignedToViewer,
  };
}

/**
 * The link of a public listing page, `/properties/<words>-<code>` (listing-detail E07-S1), with its host or without one,
 * and with any trailing "/", query and fragment. The segment rule is `parseListingSegment`'s, repeated here because the
 * entry of listing-detail is for Server Components.
 */
const PUBLIC_LISTING_LINK =
  /^(?:https?:\/\/[^\s/?#]+|[^\s/?#]+\.[a-z]{2,}(?::\d+)?)?\/properties\/(?:[^\s/?#]*-)?td-[2-9a-hj-np-z]{4}-[2-9a-hj-np-z]{4}\/?(?:[?#]\S*)?$/i;

/**
 * True for a text the lookup does not send, because it looks like a phone number (SV-481). A link of a public listing
 * page is recognised first and is always sent.
 */
export const isHeldBackAsPhoneNumber = (text: string): boolean =>
  !PUBLIC_LISTING_LINK.test(text.trim()) && containsSeparatedPhoneNumber(text);

export function codeLookupOutcome(result: ApiResult<ListingCodeLookup>): CodeLookupOutcome {
  if (result.ok) {
    const { outcome, listing } = result.data;
    if (outcome === "FOUND" && listing !== null) {
      return { kind: "found", found: foundOf(listing), callerLine: listing.visible ? "readBack" : "channelLine" };
    }
    if (outcome === "NO_MATCH") return { kind: "noMatch", callerLine: "channelLine" };
    if (outcome === "OWNER_REQUEST_CODE") return { kind: "ownerRequest" };
    // An answer outside the contract (FOUND without its listing): a failure, never a miss.
    return { kind: "failed" };
  }
  switch (result.kind) {
    case "signed-out":
    case "unavailable":
      return { kind: "hidden" };
    case "network":
    case "http":
      return { kind: "failed" };
  }
}
