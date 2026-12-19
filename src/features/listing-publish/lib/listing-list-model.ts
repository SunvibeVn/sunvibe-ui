import type { ApiResult } from "@/features/auth/client";

import type { ListingList, ListingListItem } from "../types";

import { listingReasonKey, type ListingReasonKey } from "./listing-list-text";
import { listingPath } from "./listing-model";
import { listingStateKey, reasonGroupKey, type ListingStateKey, type ReasonGroupKey } from "./listing-text";

/** A line under "Not shown": a reason, with E05's groups after "Advertising right", or the row's one sentence. */
export type ListingRowLine =
  | { kind: "reason"; key: ListingReasonKey; groupKeys: ReasonGroupKey[] }
  | { kind: "sentence"; key: "list.conditionsUnread" | "list.noPublicData" };

export type ListingBadgeKey = "list.reconfirmationDue" | "list.takedownMarked";

/**
 * One row of the listing list (spec section 6, E06S16a-D2, D3), its texts as keys below `ListingPublish`: the state
 * badge, "Shown" or "Not shown", the lines in the order the row shows them, the badges, and the two dates as the API
 * wrote them (the view formats them, E06S16a-P10).
 */
export type ListingListRow = {
  listingId: string;
  href: string;
  code: string;
  stateKey: ListingStateKey;
  shownKey: "list.shown" | "list.notShown";
  lines: ListingRowLine[];
  badgeKeys: ListingBadgeKey[];
  agreementEndDate: string | null;
  createdAt: string;
};

/**
 * The lines of a row not shown (E06S16a-D2): the reasons in the answer's order, E05's groups after "Advertising right";
 * then "Conditions could not be read." when the facts could not be read, never on an Archived row (D2 (1)); or "No
 * public data yet." when no reason stops it and its facts were read (D2 (4)). The code lookup shows the same lines for
 * a found listing (listing-detail E07S15b-D4), so it reads only the fields both answers hold.
 */
export function listingRowLines(
  item: Pick<ListingListItem, "visible" | "reasons" | "reasonGroups" | "conditionsRead" | "state">,
): ListingRowLine[] {
  if (item.visible) return [];
  const lines: ListingRowLine[] = item.reasons.map((reason) => ({
    kind: "reason",
    key: listingReasonKey(reason),
    groupKeys: reason === "ADVERTISING_RIGHT" ? item.reasonGroups.map(reasonGroupKey) : [],
  }));
  if (!item.conditionsRead && item.state !== "ARCHIVED") {
    lines.push({ kind: "sentence", key: "list.conditionsUnread" });
  } else if (item.conditionsRead && item.reasons.length === 0) {
    lines.push({ kind: "sentence", key: "list.noPublicData" });
  }
  return lines;
}

function badgesOf(item: ListingListItem): ListingBadgeKey[] {
  const badges: ListingBadgeKey[] = [];
  if (item.reconfirmationDue) badges.push("list.reconfirmationDue");
  if (item.takedownMarked) badges.push("list.takedownMarked");
  return badges;
}

/** The rows of an answer, in the server's order (newest listing first). */
export function listingListRows(list: ListingList): ListingListRow[] {
  return list.items.map((item) => ({
    listingId: item.listingId,
    href: listingPath(item.listingId),
    code: item.code,
    stateKey: listingStateKey(item.state),
    shownKey: item.visible ? "list.shown" : "list.notShown",
    lines: listingRowLines(item),
    badgeKeys: badgesOf(item),
    agreementEndDate: item.agreementEndDate,
    createdAt: item.createdAt,
  }));
}

/**
 * What one read of the list answers (spec section 6), by kind, never by message: `page` with its rows; `hidden` for a
 * session answer (signed out or unavailable, which the session screens show); `forbidden` for a 403; `cursorRefused` for
 * a 400 naming `cursor` (E06S16a-D4: the row it named left the caller's scope since the answer before); `error` for any
 * other failure.
 */
export type ListingListOutcome =
  | { kind: "page"; rows: ListingListRow[]; hasMore: boolean; nextCursor: string | null }
  | { kind: "hidden" }
  | { kind: "forbidden" }
  | { kind: "cursorRefused" }
  | { kind: "error" };

export function listingListOutcome(result: ApiResult<ListingList>): ListingListOutcome {
  if (result.ok) {
    return { kind: "page", rows: listingListRows(result.data), hasMore: result.data.hasMore, nextCursor: result.data.nextCursor };
  }
  switch (result.kind) {
    case "signed-out":
    case "unavailable":
      return { kind: "hidden" };
    case "network":
      return { kind: "error" };
    case "http":
      if (result.status === 403) return { kind: "forbidden" };
      if (result.status === 400 && result.fieldErrors.some((error) => error.field === "cursor")) return { kind: "cursorRefused" };
      return { kind: "error" };
  }
}
