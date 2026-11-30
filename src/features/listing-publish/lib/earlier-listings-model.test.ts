import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { ListingEarlierListing, ListingEarlierListings, ListingEarlierTakedown } from "../types";

import { type EarlierListingLine, earlierListingsModel } from "./earlier-listings-model";
import { phraseText } from "./revision-text";

const t = createTranslator({ locale: "en", messages: en, namespace: "ListingPublish" });

const TAKEDOWN: ListingEarlierTakedown = {
  reasonGroup: "COMPLAINT",
  note: "Hàng xóm phản ánh.",
  takenDownAt: "2026-11-29T09:00:00Z",
  takenDownByName: "Lê Văn Bình",
  reinstated: false,
  markHandled: false,
};

const EARLIER: ListingEarlierListing = {
  code: "TD-7K2M-9QXP",
  unitCode: null,
  state: "ARCHIVED",
  archive: { reasonGroup: "AGREEMENT_ENDED", archivedAt: "2026-11-30T04:00:00Z" },
  takedowns: [TAKEDOWN],
  moreTakedowns: false,
};

const EMPTY: ListingEarlierListings = { earlier: [], hasMoreEarlier: false, otherUnits: [], hasMoreOtherUnits: false };

const ok = (data: ListingEarlierListings): ApiResult<ListingEarlierListings> => ({ ok: true, status: 200, replayed: false, data });
const http = (status: number, code: string): ApiResult<ListingEarlierListings> => ({ ok: false, kind: "http", status, code, fieldErrors: [] });

/** A line as the section says it: each key translated, each time left as given. */
function said(line: EarlierListingLine) {
  return {
    code: line.code,
    unit: line.unit === null ? null : phraseText(t, line.unit),
    state: t(line.stateKey),
    archiveGroup: line.archiveGroupKey === null ? null : t(line.archiveGroupKey),
    archiveTime: line.archiveTime === null ? null : t(line.archiveTime.key, { time: line.archiveTime.time }),
    takedowns: line.takedowns.map((takedown) => ({
      reason: t(takedown.reasonKey),
      note: takedown.note,
      takenDownAt: takedown.takenDownAt,
      by: phraseText(t, takedown.by),
      status: t(takedown.statusKey),
    })),
    moreTakedowns: line.moreTakedownsKey === null ? null : t(line.moreTakedownsKey),
  };
}

function ready(result: ApiResult<ListingEarlierListings>) {
  const model = earlierListingsModel(result);
  if (model.kind !== "ready") throw new Error(`expected ready, got ${model.kind}`);
  return model;
}

describe("earlier listings model (listing-publish E06-S9, spec section 6, US-4 AC-2, E06S9-D12, SU-6)", () => {
  it("earlierListingsModel_bothLists_linesInOrder: the earlier listings and the other units' listings, each with its state, archive and takedowns", () => {
    const handled: ListingEarlierTakedown = { ...TAKEDOWN, reasonGroup: "SUSPECTED_FRAUD", takenDownByName: null, markHandled: true };
    const reinstated: ListingEarlierTakedown = { ...TAKEDOWN, reasonGroup: "SERIOUS_DATA_ERROR", reinstated: true };
    const byPerson: ListingEarlierListing = {
      ...EARLIER,
      code: "TD-8P2Q-R4ST",
      archive: { reasonGroup: "UNIT_LET", archivedAt: "2026-11-28T02:00:00Z" },
      takedowns: [handled, reinstated],
      moreTakedowns: true,
    };
    const other: ListingEarlierListing = { code: "TD-9A1B-C2DE", unitCode: "A-102", state: "URGENTLY_UNPUBLISHED", archive: null, takedowns: [TAKEDOWN], moreTakedowns: false };
    const model = ready(ok({ earlier: [EARLIER, byPerson], hasMoreEarlier: false, otherUnits: [other], hasMoreOtherUnits: false }));

    expect(model.earlier.map(said)).toEqual([
      {
        code: "TD-7K2M-9QXP",
        unit: null,
        state: "Archived",
        archiveGroup: "The agreement ended",
        archiveTime: "stored 2026-11-30T04:00:00Z",
        takedowns: [{ reason: "Complaint", note: "Hàng xóm phản ánh.", takenDownAt: "2026-11-29T09:00:00Z", by: "by Lê Văn Bình", status: "Not handled yet" }],
        moreTakedowns: null,
      },
      {
        code: "TD-8P2Q-R4ST",
        unit: null,
        state: "Archived",
        archiveGroup: "The unit is let",
        archiveTime: "archived 2026-11-28T02:00:00Z",
        takedowns: [
          { reason: "Suspected fraud", note: "Hàng xóm phản ánh.", takenDownAt: "2026-11-29T09:00:00Z", by: "by a staff member", status: "Handled at an approval" },
          { reason: "Serious data error", note: "Hàng xóm phản ánh.", takenDownAt: "2026-11-29T09:00:00Z", by: "by Lê Văn Bình", status: "Reinstated" },
        ],
        moreTakedowns: "Older takedowns of this listing are not shown here.",
      },
    ]);
    expect(model.otherUnits.map(said)).toEqual([
      {
        code: "TD-9A1B-C2DE",
        unit: "Unit A-102",
        state: "Urgently unpublished",
        archiveGroup: null,
        archiveTime: null,
        takedowns: [{ reason: "Complaint", note: "Hàng xóm phản ánh.", takenDownAt: "2026-11-29T09:00:00Z", by: "by Lê Văn Bình", status: "Not handled yet" }],
        moreTakedowns: null,
      },
    ]);
    expect(model.flagKeys).toEqual([]);
    expect(model.emptyKey).toBeNull();
  });

  it("earlierListingsModel_archiveAnswers_groupAndTime: an effective archive (no time) and an archive nobody recorded (no group) say only what is known; the system's time reads 'stored {time}'", () => {
    const effective: ListingEarlierListing = { ...EARLIER, archive: { reasonGroup: "AGREEMENT_ENDED", archivedAt: null } };
    const unrecorded: ListingEarlierListing = { ...EARLIER, code: "TD-8P2Q-R4ST", archive: { reasonGroup: null, archivedAt: null } };
    const model = ready(ok({ ...EMPTY, earlier: [effective, unrecorded] }));
    expect(model.earlier.map(said).map(({ archiveGroup, archiveTime }) => ({ archiveGroup, archiveTime }))).toEqual([
      { archiveGroup: "The agreement ended", archiveTime: null },
      { archiveGroup: null, archiveTime: null },
    ]);
  });

  it("earlierListingsModel_flags_theirSentences: each bound flag that is true reads its sentence, also with no line", () => {
    expect(ready(ok({ ...EMPTY, earlier: [EARLIER], hasMoreEarlier: true, hasMoreOtherUnits: true })).flagKeys.map((key) => t(key))).toEqual([
      "More earlier listings exist than are shown here.",
      "More listings of other units exist than are shown here.",
    ]);
    const onlyOther = ready(ok({ ...EMPTY, hasMoreOtherUnits: true }));
    expect(onlyOther.flagKeys.map((key) => t(key))).toEqual(["More listings of other units exist than are shown here."]);
    expect(onlyOther.emptyKey).not.toBeNull();
  });

  it("earlierListingsModel_empty_emptySentence: both lists empty read the empty sentence", () => {
    const model = ready(ok(EMPTY));
    expect(model.earlier).toEqual([]);
    expect(model.otherUnits).toEqual([]);
    expect(model.flagKeys).toEqual([]);
    expect(t(model.emptyKey!)).toBe("No earlier listing of this unit, and no listing of another unit of this property with an open takedown.");
  });

  it("earlierListingsModel_failures_noneOrError: loading before an answer; nothing for the one 404 and a session answer; an error for anything else", () => {
    expect(earlierListingsModel(null)).toEqual({ kind: "loading" });
    expect(earlierListingsModel(http(404, "NOT_FOUND"))).toEqual({ kind: "none" });
    for (const result of [{ ok: false, kind: "signed-out" }, { ok: false, kind: "unavailable" }] as ApiResult<ListingEarlierListings>[]) {
      expect(earlierListingsModel(result)).toEqual({ kind: "none" });
    }
    for (const result of [http(500, "INTERNAL_ERROR"), http(403, "FORBIDDEN"), { ok: false, kind: "network" } as ApiResult<ListingEarlierListings>]) {
      expect(earlierListingsModel(result)).toEqual({ kind: "error" });
    }
  });
});
