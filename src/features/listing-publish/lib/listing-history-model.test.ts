import { describe, expect, it } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { ListingHistory, ListingHistoryItem } from "../types";

import { listingHistoryOutcome, listingHistoryRows } from "./listing-history-model";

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

  it("listingHistoryModel_results_kindsFromApi: a page with its rows and cursor, nothing for a session answer, an error for any other failure", () => {
    const page: ApiResult<ListingHistory> = {
      ok: true,
      status: 200,
      replayed: false,
      data: { items: [at({ action: "CREATED" })], hasMore: true, nextCursor: "01JH000000000000000000000H" },
    };
    const http = (status: number, code: string): ApiResult<ListingHistory> => ({ ok: false, kind: "http", status, code, fieldErrors: [] });

    expect(listingHistoryOutcome(page)).toEqual({
      kind: "page",
      rows: [{ key: "history.actions.CREATED", revisionNo: null, actor: { kind: "name", name: "Mai Pham" }, occurredAt: "2026-12-17T20:00:00Z" }],
      hasMore: true,
      nextCursor: "01JH000000000000000000000H",
    });
    expect(listingHistoryOutcome({ ok: false, kind: "signed-out" })).toEqual({ kind: "hidden" });
    expect(listingHistoryOutcome({ ok: false, kind: "unavailable" })).toEqual({ kind: "hidden" });
    expect(listingHistoryOutcome({ ok: false, kind: "network" })).toEqual({ kind: "error" });
    for (const answer of [http(400, "VALIDATION_FAILED"), http(403, "FORBIDDEN"), http(404, "NOT_FOUND"), http(500, "INTERNAL_ERROR")]) {
      expect(listingHistoryOutcome(answer)).toEqual({ kind: "error" });
    }
  });
});
