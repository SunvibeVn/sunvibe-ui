import { describe, expect, it } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { ListingList, ListingListItem } from "../types";

import { listingListOutcome, listingListRows, type ListingListRow } from "./listing-list-model";

const ITEM: ListingListItem = {
  listingId: "01JG000000000000000000000A",
  code: "TD-7K3M-Q9TX",
  state: "PUBLISHED",
  createdAt: "2026-12-17T20:00:00Z",
  visible: true,
  conditionsRead: true,
  reasons: [],
  reasonGroups: [],
  reconfirmationDue: false,
  takedownMarked: false,
  agreementEndDate: "2027-03-31",
};

const item = (over: Partial<ListingListItem>): ListingListItem => ({ ...ITEM, ...over });

const answered = (data: ListingList): ApiResult<ListingList> => ({ ok: true, status: 200, replayed: false, data });

/** A row's texts in the order the row shows them: the state badge, Shown or Not shown, the reasons with E05's groups, the sentence, the badges. */
const textsOf = (row: ListingListRow): string[] => [
  row.stateKey,
  row.shownKey,
  ...row.lines.flatMap((line) => (line.kind === "reason" ? [line.key, ...line.groupKeys] : [line.key])),
  ...row.badgeKeys,
];

const textsOfItems = (items: ListingListItem[]) => listingListRows({ items, hasMore: false, nextCursor: null }).map(textsOf);

describe("listing list model (listing-publish E06-S16a, spec section 6, E06S16a-D2, D3, D4, UT-2)", () => {
  it("listingListModel_rows_textsPerCase: each case of ST-3 gives the texts of section 6 in their order", () => {
    const [first] = listingListRows({ items: [ITEM], hasMore: false, nextCursor: null });
    expect(first).toEqual({
      listingId: ITEM.listingId,
      href: `/workspace/listings/${ITEM.listingId}`,
      code: "TD-7K3M-Q9TX",
      stateKey: "states.PUBLISHED",
      shownKey: "list.shown",
      lines: [],
      badgeKeys: [],
      agreementEndDate: "2027-03-31",
      createdAt: "2026-12-17T20:00:00Z",
    });

    expect(
      textsOfItems([
        // A Published row that is shown: no reason and no sentence.
        ITEM,
        // Not shown for the advertising right, with two of E05's groups after it.
        item({ visible: false, reasons: ["ADVERTISING_RIGHT"], reasonGroups: ["NOT_STARTED", "OWNER"] }),
        // One row for each other reason.
        item({ state: "PAUSED", visible: false, reasons: ["LISTING_STATE"] }),
        item({ visible: false, reasons: ["TERMS_NOT_IN_EFFECT"] }),
        item({ visible: false, reasons: ["UNIT_NOT_AVAILABLE"] }),
        item({ visible: false, reasons: ["FRESHNESS"] }),
        // Several reasons in the answer's order, the groups right after "Advertising right".
        item({
          state: "PAUSED",
          visible: false,
          reasons: ["LISTING_STATE", "ADVERTISING_RIGHT", "FRESHNESS"],
          reasonGroups: ["SUSPENDED"],
        }),
        // Not shown with no reason and readable facts.
        item({ visible: false }),
        // Published with unreadable facts: the sentence, never "No public data yet.".
        item({ visible: false, conditionsRead: false }),
        // Archived with unreadable facts: "Listing state" only, as read and as the server answers it.
        item({ state: "ARCHIVED", visible: false, reasons: ["LISTING_STATE"], conditionsRead: false }),
        item({ state: "ARCHIVED", visible: false, reasons: ["LISTING_STATE"] }),
        // Paused with unreadable facts: "Listing state", then the sentence.
        item({ state: "PAUSED", visible: false, reasons: ["LISTING_STATE"], conditionsRead: false }),
        // The two badges, together and alone.
        item({ reconfirmationDue: true, takedownMarked: true }),
        item({ reconfirmationDue: true }),
        item({ takedownMarked: true }),
        // Each state's badge.
        item({ state: "UNPUBLISHED", visible: false, reasons: ["LISTING_STATE"] }),
        item({ state: "URGENTLY_UNPUBLISHED", visible: false, reasons: ["LISTING_STATE"] }),
      ]),
    ).toEqual([
      ["states.PUBLISHED", "list.shown"],
      ["states.PUBLISHED", "list.notShown", "list.reasons.ADVERTISING_RIGHT", "reasons.NOT_STARTED", "reasons.OWNER"],
      ["states.PAUSED", "list.notShown", "list.reasons.LISTING_STATE"],
      ["states.PUBLISHED", "list.notShown", "list.reasons.TERMS_NOT_IN_EFFECT"],
      ["states.PUBLISHED", "list.notShown", "list.reasons.UNIT_NOT_AVAILABLE"],
      ["states.PUBLISHED", "list.notShown", "list.reasons.FRESHNESS"],
      [
        "states.PAUSED",
        "list.notShown",
        "list.reasons.LISTING_STATE",
        "list.reasons.ADVERTISING_RIGHT",
        "reasons.SUSPENDED",
        "list.reasons.FRESHNESS",
      ],
      ["states.PUBLISHED", "list.notShown", "list.noPublicData"],
      ["states.PUBLISHED", "list.notShown", "list.conditionsUnread"],
      ["states.ARCHIVED", "list.notShown", "list.reasons.LISTING_STATE"],
      ["states.ARCHIVED", "list.notShown", "list.reasons.LISTING_STATE"],
      ["states.PAUSED", "list.notShown", "list.reasons.LISTING_STATE", "list.conditionsUnread"],
      ["states.PUBLISHED", "list.shown", "list.reconfirmationDue", "list.takedownMarked"],
      ["states.PUBLISHED", "list.shown", "list.reconfirmationDue"],
      ["states.PUBLISHED", "list.shown", "list.takedownMarked"],
      ["states.UNPUBLISHED", "list.notShown", "list.reasons.LISTING_STATE"],
      ["states.URGENTLY_UNPUBLISHED", "list.notShown", "list.reasons.LISTING_STATE"],
    ]);

    const [noEnd] = listingListRows({ items: [item({ agreementEndDate: null })], hasMore: false, nextCursor: null });
    expect(noEnd?.agreementEndDate).toBeNull();
  });

  it("listingListModel_results_kindsFromApi: the answer's kind decides the result, never its message", () => {
    const page: ListingList = { items: [ITEM], hasMore: true, nextCursor: "01JG000000000000000000000A" };
    const results: ApiResult<ListingList>[] = [
      answered(page),
      answered({ items: [], hasMore: true, nextCursor: null }),
      { ok: false, kind: "signed-out" },
      { ok: false, kind: "unavailable" },
      { ok: false, kind: "network" },
      { ok: false, kind: "http", status: 403, code: "FORBIDDEN", fieldErrors: [] },
      {
        ok: false,
        kind: "http",
        status: 400,
        code: "VALIDATION_FAILED",
        fieldErrors: [{ field: "cursor", message: "x" }],
      },
      {
        ok: false,
        kind: "http",
        status: 400,
        code: "VALIDATION_FAILED",
        fieldErrors: [{ field: "state", message: "x" }],
      },
      { ok: false, kind: "http", status: 500, code: "INTERNAL_ERROR", fieldErrors: [] },
    ];

    expect(
      results.map((result) => {
        const outcome = listingListOutcome(result);
        return outcome.kind === "page"
          ? { kind: outcome.kind, rows: outcome.rows.map((row) => row.code), hasMore: outcome.hasMore, nextCursor: outcome.nextCursor }
          : outcome;
      }),
    ).toEqual([
      { kind: "page", rows: ["TD-7K3M-Q9TX"], hasMore: true, nextCursor: "01JG000000000000000000000A" },
      { kind: "page", rows: [], hasMore: true, nextCursor: null },
      { kind: "hidden" },
      { kind: "hidden" },
      { kind: "error" },
      { kind: "forbidden" },
      { kind: "cursorRefused" },
      { kind: "error" },
      { kind: "error" },
    ]);
  });
});
