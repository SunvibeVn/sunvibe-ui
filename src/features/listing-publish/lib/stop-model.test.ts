import { describe, expect, it } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { ListingStops } from "../types";

import { stopModel } from "./stop-model";

const LISTING_ID = "01JG000000000000000000000L";

/** A Published listing, revision 1 live and revision 2 approved and waiting, read by its assigned Sale. */
const PUBLISHED: ListingStops = {
  listingId: LISTING_ID,
  state: "PUBLISHED",
  dataVersion: 9,
  pause: null,
  takedown: null,
  liveRevisionNo: 1,
  approvedRevisionNo: 2,
  viewerMayPause: true,
  viewerMayResume: false,
  viewerMayTakeDown: true,
  viewerMayReinstate: false,
  reinstateNotEligibleReasons: [],
};

const PAUSE = { reasonGroup: "CONTENT_EDIT", note: "Đổi ảnh phòng.", pausedAt: "2026-11-29T02:00:00Z" } as const;
const TAKEDOWN = { reasonGroup: "COMPLAINT", note: "Khách báo sai giá.", takenDownAt: "2026-11-29T03:00:00Z", stateBefore: "PAUSED" } as const;

const ok = (data: ListingStops): ApiResult<ListingStops> => ({ ok: true, status: 200, replayed: false, data });
const http = (status: number, code: string): ApiResult<ListingStops> => ({ ok: false, kind: "http", status, code, fieldErrors: [] });

describe("stops model (listing-publish E06-S8, spec section 6, E06S8-D10, D14, SU-1, SU-4)", () => {
  it("stopModel_published_sentenceAndHints: loading before the answer; a Published listing reads its sentence, no record, the revision numbers, the data version and the four hints", () => {
    expect(stopModel(null)).toEqual({ kind: "loading" });
    expect(stopModel(ok(PUBLISHED))).toEqual({
      kind: "ready",
      state: "PUBLISHED",
      dataVersion: 9,
      sentenceKey: "stops.states.PUBLISHED",
      pause: null,
      takedown: null,
      liveRevisionNo: 1,
      approvedRevisionNo: 2,
      mayPause: true,
      mayResume: false,
      mayTakeDown: true,
      mayReinstate: false,
      notEligibleKeys: [],
    });
  });

  it("stopModel_unpublished_neverLiveSentence: an Unpublished listing reads 'This listing has never been live.' and its hints as answered", () => {
    expect(
      stopModel(ok({ ...PUBLISHED, state: "UNPUBLISHED", liveRevisionNo: null, approvedRevisionNo: null, viewerMayPause: false, viewerMayTakeDown: false })),
    ).toMatchObject({ kind: "ready", sentenceKey: "stops.states.UNPUBLISHED", liveRevisionNo: null, approvedRevisionNo: null, mayPause: false, mayTakeDown: false });
  });

  it("stopModel_paused_pauseRecordNoStateSentence: a Paused listing reads its open pause (reason, note as answered, time) in place of a state sentence", () => {
    const model = stopModel(ok({ ...PUBLISHED, state: "PAUSED", pause: PAUSE, viewerMayPause: false, viewerMayResume: true }));
    expect(model).toMatchObject({
      kind: "ready",
      state: "PAUSED",
      sentenceKey: null,
      pause: { reasonKey: "stops.pauseReasons.CONTENT_EDIT", note: "Đổi ảnh phòng.", pausedAt: "2026-11-29T02:00:00Z" },
      takedown: null,
      mayResume: true,
      mayPause: false,
    });
  });

  it("stopModel_urgentlyUnpublished_bothRecordsReturnAndReasons: an Urgently unpublished listing reads its takedown with the state it returns to, the pause it keeps, and the reasons the viewer may not reinstate in their order", () => {
    const model = stopModel(
      ok({
        ...PUBLISHED,
        state: "URGENTLY_UNPUBLISHED",
        pause: PAUSE,
        takedown: TAKEDOWN,
        viewerMayPause: false,
        viewerMayTakeDown: false,
        reinstateNotEligibleReasons: ["NOT_A_REVIEWER", "AUTHOR", "ASSIGNED_SALE"],
      }),
    );
    expect(model).toMatchObject({
      kind: "ready",
      state: "URGENTLY_UNPUBLISHED",
      sentenceKey: null,
      pause: { reasonKey: "stops.pauseReasons.CONTENT_EDIT" },
      takedown: { reasonKey: "stops.takedownReasons.COMPLAINT", note: "Khách báo sai giá.", takenDownAt: "2026-11-29T03:00:00Z", returnKey: "stops.returnTo.PAUSED" },
      mayReinstate: false,
      notEligibleKeys: ["stops.notEligibleReasons.NOT_A_REVIEWER", "stops.notEligibleReasons.AUTHOR", "stops.notEligibleReasons.ASSIGNED_SALE"],
    });

    for (const stateBefore of ["UNPUBLISHED", "PUBLISHED", "PAUSED"] as const) {
      const each = stopModel(ok({ ...PUBLISHED, state: "URGENTLY_UNPUBLISHED", takedown: { ...TAKEDOWN, stateBefore }, viewerMayReinstate: true }));
      if (each.kind !== "ready" || each.takedown === null) throw new Error(`expected ready with a takedown, got ${each.kind}`);
      expect(each.takedown.returnKey).toBe(`stops.returnTo.${stateBefore}`);
      expect(each.mayReinstate).toBe(true);
      expect(each.notEligibleKeys).toEqual([]);
    }
  });

  it("stopModel_archived_archivedOnly: a read answering ARCHIVED is the archived sentence only, whatever else it holds", () => {
    expect(stopModel(ok({ ...PUBLISHED, state: "ARCHIVED", viewerMayTakeDown: true }))).toEqual({ kind: "archived" });
  });

  it("stopModel_unknownCodes_fallbackKeys: a state, group, return state or reason this UI does not know reads stops.unknown, never dropped", () => {
    const model = stopModel(
      ok({
        ...PUBLISHED,
        state: "NEW_STATE" as ListingStops["state"],
        pause: { ...PAUSE, reasonGroup: "NEW_GROUP" as typeof PAUSE.reasonGroup },
        takedown: { ...TAKEDOWN, reasonGroup: "NEW_GROUP" as typeof TAKEDOWN.reasonGroup, stateBefore: "NEW_STATE" as typeof TAKEDOWN.stateBefore },
        reinstateNotEligibleReasons: ["NEW_REASON" as ListingStops["reinstateNotEligibleReasons"][number]],
      }),
    );
    expect(model).toMatchObject({
      kind: "ready",
      sentenceKey: "stops.unknown",
      pause: { reasonKey: "stops.unknown" },
      takedown: { reasonKey: "stops.unknown", returnKey: "stops.unknown" },
      notEligibleKeys: ["stops.unknown"],
    });
  });

  it("stopModel_failures_noneOrError: the one 404 and the session answers show nothing; a 403, a 500 and no answer are the error with Try again", () => {
    const none: ApiResult<ListingStops>[] = [http(404, "NOT_FOUND"), { ok: false, kind: "signed-out" }, { ok: false, kind: "unavailable", retryAfterSeconds: 30 }];
    for (const result of none) expect(stopModel(result)).toEqual({ kind: "none" });
    const errors: ApiResult<ListingStops>[] = [http(403, "FORBIDDEN"), http(500, "INTERNAL_ERROR"), { ok: false, kind: "network" }];
    for (const result of errors) expect(stopModel(result)).toEqual({ kind: "error" });
  });
});
