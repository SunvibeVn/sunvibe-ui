import type { ApiResult } from "@/features/auth/client";

import type { ListingHistory } from "../types";

import { historyActionKey, type HistoryActionKey } from "./listing-history-text";

/** Who did it: the staff member's name, or a key below `ListingPublish` ("System", or "A staff member"). */
export type HistoryActor = { kind: "name"; name: string } | { kind: "key"; key: "history.system" | "history.staff" };

/**
 * One event of the listing's history (spec section 6, E06S16a-D6, D7): its label, its revision only when the event
 * names one (D8), the actor, and the instant as the API wrote it (the section formats it).
 */
export type ListingHistoryRow = {
  key: HistoryActionKey;
  revisionNo: number | null;
  actor: HistoryActor;
  occurredAt: string;
};

/**
 * The actor of an event (E06S16a-D7): "System" for the system; a staff member's name when the answer gives one; else "A
 * staff member", whatever the reason the name is left out (an account the directory does not know, or an urgent
 * unpublish shown to a viewer who may not see who did it).
 */
function actorOf(actorType: string, actorName: string | null): HistoryActor {
  if (actorType === "SYSTEM") return { kind: "key", key: "history.system" };
  return actorName !== null && actorName !== "" ? { kind: "name", name: actorName } : { kind: "key", key: "history.staff" };
}

/** The rows of a page of the history, in the server's order (newest first). */
export function listingHistoryRows(history: ListingHistory): ListingHistoryRow[] {
  return history.items.map((item) => ({
    key: historyActionKey(item.action),
    revisionNo: item.revisionNo,
    actor: actorOf(item.actorType, item.actorName),
    occurredAt: item.occurredAt,
  }));
}

/**
 * What one read of a page of the history answers (spec section 6), by kind, never by message: `page` with its rows and
 * the cursor of the next page; `hidden` for a session answer (signed out or unavailable, which the session screens show);
 * `error` for any other failure, which the section offers to read again.
 */
export type ListingHistoryOutcome =
  | { kind: "page"; rows: ListingHistoryRow[]; hasMore: boolean; nextCursor: string | null }
  | { kind: "hidden" }
  | { kind: "error" };

export function listingHistoryOutcome(result: ApiResult<ListingHistory>): ListingHistoryOutcome {
  if (result.ok) {
    return { kind: "page", rows: listingHistoryRows(result.data), hasMore: result.data.hasMore, nextCursor: result.data.nextCursor };
  }
  return result.kind === "signed-out" || result.kind === "unavailable" ? { kind: "hidden" } : { kind: "error" };
}
