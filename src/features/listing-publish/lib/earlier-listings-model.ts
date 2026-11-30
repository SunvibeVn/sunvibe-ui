import type { ApiResult } from "@/features/auth/client";

import type { ListingEarlierListing, ListingEarlierListings, ListingEarlierTakedown } from "../types";

import { archiveGroupKey } from "./archive-text";
import { listingStateKey } from "./listing-text";
import type { ListingKey, Phrase } from "./revision-text";
import { takedownReasonKey } from "./stop-text";
import { takenDownBy } from "./takedown-mark-model";

/** One takedown of an earlier listing: its group, private note, time, who, and whether it was reinstated or handled. */
export type EarlierTakedownLine = { reasonKey: ListingKey; note: string; takenDownAt: string; by: Phrase; statusKey: ListingKey };

/** One listing of the history: its code, the unit's code for another unit, its state, its archive and its takedowns. */
export type EarlierListingLine = {
  code: string;
  unit: Phrase | null;
  stateKey: ListingKey;
  archiveGroupKey: ListingKey | null;
  /** The archive's time: "stored {time}" for the system's, "archived {time}" for a person's; null before it is stored. */
  archiveTime: { key: ListingKey; time: string } | null;
  takedowns: EarlierTakedownLine[];
  moreTakedownsKey: ListingKey | null;
};

/**
 * "Earlier listings and takedowns" on the review page (listing-publish US-4 AC-2, spec section 6, E06S9-D12). `none`:
 * the one 404 or a session answer; `ready`: the earlier listings of the unit and mode, the listings of the property's
 * other units with an open takedown, the sentences of the bound flags that are true, and the empty sentence when both
 * lists are empty. The notes and names are text only.
 */
export type EarlierListingsModel =
  | { kind: "loading" }
  | { kind: "none" }
  | { kind: "error" }
  | { kind: "ready"; earlier: EarlierListingLine[]; otherUnits: EarlierListingLine[]; flagKeys: ListingKey[]; emptyKey: ListingKey | null };

function statusKey(takedown: ListingEarlierTakedown): ListingKey {
  if (takedown.reinstated) return "earlierListings.statuses.reinstated";
  return takedown.markHandled ? "earlierListings.statuses.handled" : "earlierListings.statuses.open";
}

function lineOf(listing: ListingEarlierListing): EarlierListingLine {
  const { archive } = listing;
  let archiveTime: EarlierListingLine["archiveTime"] = null;
  if (archive !== null && archive.archivedAt !== null) {
    archiveTime = { key: archive.reasonGroup === "AGREEMENT_ENDED" ? "earlierListings.stored" : "earlierListings.archivedOn", time: archive.archivedAt };
  }
  return {
    code: listing.code,
    unit: listing.unitCode === null ? null : { key: "earlierListings.unit", values: { code: listing.unitCode } },
    stateKey: listingStateKey(listing.state),
    archiveGroupKey: archive === null || archive.reasonGroup === null ? null : archiveGroupKey(archive.reasonGroup),
    archiveTime,
    takedowns: listing.takedowns.map((takedown) => ({
      reasonKey: takedownReasonKey(takedown.reasonGroup),
      note: takedown.note,
      takenDownAt: takedown.takenDownAt,
      by: takenDownBy(takedown.takenDownByName),
      statusKey: statusKey(takedown),
    })),
    moreTakedownsKey: listing.moreTakedowns ? "earlierListings.moreTakedowns" : null,
  };
}

/** The section's model from the earlier-listings read; null while it has not answered. */
export function earlierListingsModel(result: ApiResult<ListingEarlierListings> | null): EarlierListingsModel {
  if (result === null) return { kind: "loading" };
  if (result.ok) {
    const { earlier, hasMoreEarlier, otherUnits, hasMoreOtherUnits } = result.data;
    const flagKeys: ListingKey[] = [];
    if (hasMoreEarlier) flagKeys.push("earlierListings.moreEarlier");
    if (hasMoreOtherUnits) flagKeys.push("earlierListings.moreOtherUnits");
    return {
      kind: "ready",
      earlier: earlier.map(lineOf),
      otherUnits: otherUnits.map(lineOf),
      flagKeys,
      emptyKey: earlier.length === 0 && otherUnits.length === 0 ? "earlierListings.empty" : null,
    };
  }
  switch (result.kind) {
    case "signed-out":
    case "unavailable":
      return { kind: "none" };
    case "network":
      return { kind: "error" };
    case "http":
      return result.status === 404 ? { kind: "none" } : { kind: "error" };
  }
}
