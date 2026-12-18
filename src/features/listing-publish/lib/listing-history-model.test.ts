import { describe, expect, it } from "vitest";

import type { ListingHistoryItem } from "../types";

import { listingHistoryRows } from "./listing-history-model";

const at = (over: Partial<ListingHistoryItem> & Pick<ListingHistoryItem, "action">): ListingHistoryItem => ({
  revisionNo: null,
  actorType: "STAFF",
  actorName: "Mai Pham",
  occurredAt: "2026-12-17T20:00:00Z",
  ...over,
});

describe("listing history model (listing-publish E06-S16a, spec section 6, E06S16a-D6, D7, UT-4)", () => {
  it("listingHistoryModel_items_actorAndRevisionLines: each event becomes its label, its revision only when given, the actor and the instant as read", () => {
    const items: ListingHistoryItem[] = [
      at({ action: "CREATED" }),
      at({ action: "REVISION_SUBMITTED", revisionNo: 2, occurredAt: "2026-12-18T01:30:00Z" }),
      at({ action: "REVISION_PUT_LIVE_ON_CONFIRMATION", revisionNo: 2, actorType: "SYSTEM", actorName: null }),
      at({ action: "LISTING_TAKEN_DOWN", actorName: null }),
      at({ action: "REVISION_APPROVED", revisionNo: 3, actorName: "" }),
      { ...at({ action: "CREATED" }), action: "NEW_ACTION" as ListingHistoryItem["action"] },
    ];

    expect(listingHistoryRows({ items, hasMore: false, nextCursor: null })).toEqual([
      {
        key: "history.actions.CREATED",
        revisionNo: null,
        actor: { kind: "name", name: "Mai Pham" },
        occurredAt: "2026-12-17T20:00:00Z",
      },
      {
        key: "history.actions.REVISION_SUBMITTED",
        revisionNo: 2,
        actor: { kind: "name", name: "Mai Pham" },
        occurredAt: "2026-12-18T01:30:00Z",
      },
      {
        key: "history.actions.REVISION_PUT_LIVE_ON_CONFIRMATION",
        revisionNo: 2,
        actor: { kind: "key", key: "history.system" },
        occurredAt: "2026-12-17T20:00:00Z",
      },
      {
        key: "history.actions.LISTING_TAKEN_DOWN",
        revisionNo: null,
        actor: { kind: "key", key: "history.staff" },
        occurredAt: "2026-12-17T20:00:00Z",
      },
      {
        key: "history.actions.REVISION_APPROVED",
        revisionNo: 3,
        actor: { kind: "key", key: "history.staff" },
        occurredAt: "2026-12-17T20:00:00Z",
      },
      {
        key: "history.actions.OTHER",
        revisionNo: null,
        actor: { kind: "name", name: "Mai Pham" },
        occurredAt: "2026-12-17T20:00:00Z",
      },
    ]);
  });
});
