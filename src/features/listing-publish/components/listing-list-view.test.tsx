import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Activity } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";
import type { FieldError } from "@/lib/api";

import type { ListingList, ListingListItem, ListingListQuery } from "../types";

// Edges only: the address, the router and the list read, so no request leaves the test.
const { address, router } = vi.hoisted(() => ({
  address: { query: "" },
  router: { replace: vi.fn(), push: vi.fn() },
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/workspace/listings",
  useSearchParams: () => new URLSearchParams(address.query),
  useRouter: () => router,
}));

vi.mock("../services/listing-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/listing-api")>()),
  getListings: vi.fn(),
}));

import { getListings } from "../services/listing-api";

import { ListingListView } from "./listing-list-view";

const l = en.ListingPublish.list;
const f = l.filters;
const s = en.ListingPublish.states;
const g = en.ListingPublish.reasons;
const PATH = "/workspace/listings";

const idOf = (n: number) => `01JG${String(n).padStart(22, "0")}`;

/** A Published listing that is shown, with an agreement end date. */
const ITEM: ListingListItem = {
  listingId: idOf(1),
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

const item = (n: number, code: string, over: Partial<ListingListItem> = {}): ListingListItem => ({
  ...ITEM,
  listingId: idOf(n),
  code,
  ...over,
});

const listOf = (items: ListingListItem[], hasMore = false, nextCursor: string | null = null): ListingList => ({
  items,
  hasMore,
  nextCursor,
});
const answered = (data: ListingList): ApiResult<ListingList> => ({ ok: true, status: 200, replayed: false, data });
const failed = (status: number, fieldErrors: FieldError[] = []): ApiResult<ListingList> => ({
  ok: false,
  kind: "http",
  status,
  code: status === 400 ? "VALIDATION_FAILED" : status === 403 ? "FORBIDDEN" : "INTERNAL_ERROR",
  fieldErrors,
});

/** The workspace layout's provider: English messages, in Vietnam time unless a test names another zone. */
function viewTree(timeZone = "Asia/Ho_Chi_Minh") {
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone={timeZone}>
      <ListingListView />
    </NextIntlClientProvider>
  );
}

const renderView = (timeZone?: string) => render(viewTree(timeZone));

/** The rows: the items of the list named by the heading, not the lists inside a row. */
const rowItems = () => Array.from(screen.getByRole("list", { name: l.title }).children) as HTMLElement[];
const rowCodes = () => rowItems().map((row) => within(row).getAllByRole("link")[0].textContent);
const queries = () => vi.mocked(getListings).mock.calls.map(([query]) => query);

describe("ListingListView (listing-publish E06-S16a, US-7 AC-5, spec section 6, E06S16a-D2, D4, D5, D11, UT-3)", () => {
  beforeEach(() => {
    vi.mocked(getListings).mockReset();
    router.replace.mockReset();
    router.push.mockReset();
    address.query = "";
  });

  it("listingListView_states_loadingErrorRetryForbiddenHidden: the loading line, the error with Try again reading again, the 403 sentence, and nothing for a session answer", async () => {
    vi.mocked(getListings).mockReturnValue(new Promise(() => undefined));
    const loading = renderView();
    expect((await screen.findByRole("status")).textContent).toBe(l.loading);
    expect(screen.getByRole("heading", { level: 1, name: l.title })).toBeTruthy();
    loading.unmount();

    vi.mocked(getListings).mockReset();
    vi.mocked(getListings).mockResolvedValueOnce({ ok: false, kind: "network" }).mockResolvedValueOnce(answered(listOf([ITEM])));
    const failing = renderView();
    expect(await screen.findByText(l.loadFailed)).toBeTruthy();
    expect(screen.queryByRole("list", { name: l.title })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: l.retry }));
    expect(await screen.findByRole("link", { name: ITEM.code })).toBeTruthy();
    expect(queries()).toEqual([{}, {}]);
    expect(screen.queryByText(l.loadFailed)).toBeNull();
    failing.unmount();

    vi.mocked(getListings).mockReset();
    vi.mocked(getListings).mockResolvedValue(failed(403));
    const forbidden = renderView();
    expect(await screen.findByText(l.forbidden)).toBeTruthy();
    expect(screen.queryByText(l.loadFailed)).toBeNull();
    forbidden.unmount();

    vi.mocked(getListings).mockReset();
    vi.mocked(getListings).mockResolvedValue({ ok: false, kind: "signed-out" });
    const hidden = renderView();
    await waitFor(() => expect(hidden.container.textContent).toBe(""));
    expect(getListings).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(l.forbidden)).toBeNull();
  });

  it("listingListView_empty_withAndWithoutFilters: no row reads No listing yet. without a filter and No listing matches. with one", async () => {
    vi.mocked(getListings).mockResolvedValue(answered(listOf([])));

    const first = renderView();
    expect(await screen.findByText(l.empty)).toBeTruthy();
    expect(screen.queryByText(l.emptyFiltered)).toBeNull();
    first.unmount();

    address.query = "state=ARCHIVED";
    renderView();
    expect(await screen.findByText(l.emptyFiltered)).toBeTruthy();
    expect(screen.queryByText(l.empty)).toBeNull();
    expect(screen.queryByText(l.noMatchSoFar)).toBeNull();
    expect(getListings).toHaveBeenLastCalledWith({ state: "ARCHIVED" });
  });

  it("listingListView_note_underHeading: the note on Shown stands right under the heading Listings (E06S16a-D2 (6))", async () => {
    vi.mocked(getListings).mockResolvedValue(answered(listOf([ITEM])));

    renderView();

    const heading = await screen.findByRole("heading", { level: 1, name: l.title });
    expect(heading.nextElementSibling?.textContent).toBe(
      "Shown means the listing meets every display rule and has public data. Public listing pages show it only where they are switched on.",
    );
    expect(await screen.findByRole("link", { name: ITEM.code })).toBeTruthy();
  });

  it("listingListView_codeLookup_betweenNoteAndFilters: the heading Listings, the note, the heading Find a listing by code, then the first filter control (listing-detail E07-S15b, UT-4, E07S15b-D12)", async () => {
    vi.mocked(getListings).mockResolvedValue(answered(listOf([ITEM])));

    renderView();
    await screen.findByRole("link", { name: ITEM.code });

    const order = [
      screen.getByRole("heading", { level: 1, name: l.title }),
      screen.getByText(l.note, { exact: true }),
      screen.getByRole("heading", { level: 2, name: "Find a listing by code" }),
      screen.getByRole("combobox", { name: f.state }),
    ];
    order.slice(1).forEach((element, index) => {
      expect(order[index].compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  it("listingListView_rows_codeAndHistoryLinks: the code opens the listing's page; the link History, named History of <code>, opens it at #history", async () => {
    const second = item(2, "TD-8P2Q-R4ST");
    vi.mocked(getListings).mockResolvedValue(answered(listOf([ITEM, second])));

    renderView();
    await screen.findByRole("link", { name: ITEM.code });

    for (const row of [ITEM, second]) {
      expect(screen.getByRole("link", { name: row.code }).getAttribute("href")).toBe(`/workspace/listings/${row.listingId}`);
      const history = screen.getByRole("link", { name: `History of ${row.code}` });
      expect(history.getAttribute("href")).toBe(`/workspace/listings/${row.listingId}#history`);
      expect(history.textContent).toBe("History");
    }
  });

  it("listingListView_rows_modelTextsRendered: each row holds the texts of its case, and none of another", async () => {
    const cases: [ListingListItem, string[]][] = [
      [item(1, "TD-2222-AAAA"), [s.PUBLISHED, l.shown]],
      [
        item(2, "TD-2222-AAAB", { visible: false, reasons: ["ADVERTISING_RIGHT"], reasonGroups: ["NOT_STARTED", "OWNER"] }),
        [s.PUBLISHED, l.notShown, l.reasons.ADVERTISING_RIGHT, g.NOT_STARTED, g.OWNER],
      ],
      [item(3, "TD-2222-AAAC", { state: "PAUSED", visible: false, reasons: ["LISTING_STATE"] }), [s.PAUSED, l.notShown, l.reasons.LISTING_STATE]],
      [
        item(4, "TD-2222-AAAD", { visible: false, reasons: ["TERMS_NOT_IN_EFFECT"] }),
        [s.PUBLISHED, l.notShown, l.reasons.TERMS_NOT_IN_EFFECT],
      ],
      [
        item(5, "TD-2222-AAAE", { visible: false, reasons: ["UNIT_NOT_AVAILABLE"] }),
        [s.PUBLISHED, l.notShown, l.reasons.UNIT_NOT_AVAILABLE],
      ],
      [item(6, "TD-2222-AAAF", { visible: false, reasons: ["FRESHNESS"] }), [s.PUBLISHED, l.notShown, l.reasons.FRESHNESS]],
      [item(7, "TD-2222-AAAG", { visible: false }), [s.PUBLISHED, l.notShown, l.noPublicData]],
      [item(8, "TD-2222-AAAH", { visible: false, conditionsRead: false }), [s.PUBLISHED, l.notShown, l.conditionsUnread]],
      [
        item(9, "TD-2222-AAAJ", { state: "ARCHIVED", visible: false, reasons: ["LISTING_STATE"], conditionsRead: false }),
        [s.ARCHIVED, l.notShown, l.reasons.LISTING_STATE],
      ],
      [
        item(10, "TD-2222-AAAK", { state: "PAUSED", visible: false, reasons: ["LISTING_STATE"], conditionsRead: false }),
        [s.PAUSED, l.notShown, l.reasons.LISTING_STATE, l.conditionsUnread],
      ],
      [
        item(11, "TD-2222-AAAL", { reconfirmationDue: true, takedownMarked: true }),
        [s.PUBLISHED, l.shown, l.reconfirmationDue, l.takedownMarked],
      ],
      [item(12, "TD-2222-AAAM", { reconfirmationDue: true }), [s.PUBLISHED, l.shown, l.reconfirmationDue]],
      [item(13, "TD-2222-AAAN", { takedownMarked: true }), [s.PUBLISHED, l.shown, l.takedownMarked]],
    ];
    const everyText = [
      ...Object.values(s),
      l.shown,
      l.notShown,
      ...Object.values(l.reasons),
      ...Object.values(g),
      l.conditionsUnread,
      l.noPublicData,
      l.reconfirmationDue,
      l.takedownMarked,
    ];
    vi.mocked(getListings).mockResolvedValue(answered(listOf(cases.map(([row]) => row))));

    renderView();
    await screen.findByRole("link", { name: "TD-2222-AAAA" });

    const rows = rowItems();
    expect(rows).toHaveLength(cases.length);
    cases.forEach(([listing, texts], index) => {
      const row = rows[index];
      expect(within(row).getAllByRole("link")[0].textContent).toBe(listing.code);
      for (const text of texts) expect(within(row).getAllByText(text, { exact: true })).toHaveLength(1);
      for (const text of everyText.filter((other) => !texts.includes(other))) {
        expect(within(row).queryByText(text, { exact: true })).toBeNull();
      }
    });
  });

  it("listingListView_rows_endAndCreatedDates: the end day reads in UTC whatever the zone, the creation in the workspace's zone; no end date reads its sentence (E06S16a-P10)", async () => {
    const noEnd = item(2, "TD-8P2Q-R4ST", { agreementEndDate: null });
    vi.mocked(getListings).mockResolvedValue(answered(listOf([ITEM, noEnd])));

    const view = renderView();
    await screen.findByRole("link", { name: ITEM.code });
    const [first, second] = rowItems();
    expect(within(first).getByText("Agreement ends Mar 31, 2027")).toBeTruthy();
    expect(within(first).getByText("Created Dec 18, 2026")).toBeTruthy();
    expect(within(second).getByText("No agreement end date")).toBeTruthy();
    expect(within(second).queryByText(/^Agreement ends/)).toBeNull();
    view.unmount();

    renderView("America/Los_Angeles");
    await screen.findByRole("link", { name: ITEM.code });
    expect(within(rowItems()[0]).getByText("Agreement ends Mar 31, 2027")).toBeTruthy();
    expect(within(rowItems()[0]).getByText("Created Dec 17, 2026")).toBeTruthy();
  });

  it("listingListView_filterPanel_labelsOptionsNoForm: the five selects with their options in order, the two date inputs, Clear filters, and no form", async () => {
    vi.mocked(getListings).mockResolvedValue(answered(listOf([ITEM])));

    const { container } = renderView();
    await screen.findByRole("link", { name: ITEM.code });

    const options = (name: string) =>
      Array.from((screen.getByRole("combobox", { name }) as HTMLSelectElement).options).map((option) => option.textContent);
    expect(options("State")).toEqual(["Any state", "Unpublished", "Published", "Paused", "Urgently unpublished", "Archived"]);
    expect(options("Shown")).toEqual(["Any", "Shown", "Not shown"]);
    expect(options("Reason")).toEqual([
      "Any reason",
      "Listing state",
      "Advertising right",
      "Rental terms changed",
      "Unit not available",
      "Freshness",
    ]);
    expect(options("Reconfirmation")).toEqual(["Any", "Due", "Not due"]);
    expect(options("Takedown mark")).toEqual(["Any", "Open mark", "No open mark"]);
    for (const label of ["Agreement ends from", "Agreement ends to"]) {
      expect((screen.getByLabelText(label) as HTMLInputElement).type).toBe("date");
    }
    expect(screen.getByRole("button", { name: "Clear filters" })).toBeTruthy();
    expect(container.querySelector("form")).toBeNull();
  });

  it("listingListView_loadMore_appendsWithCursor: Load more sends the answer's cursor with the same filters and appends the next rows", async () => {
    const second = item(2, "TD-8P2Q-R4ST");
    vi.mocked(getListings)
      .mockResolvedValueOnce(answered(listOf([ITEM], true, ITEM.listingId)))
      .mockResolvedValueOnce(answered(listOf([second])));
    address.query = "reason=FRESHNESS";

    renderView();
    await screen.findByRole("link", { name: ITEM.code });
    fireEvent.click(screen.getByRole("button", { name: l.loadMore }));

    expect(await screen.findByRole("link", { name: second.code })).toBeTruthy();
    expect(rowCodes()).toEqual([ITEM.code, second.code]);
    expect(queries()).toEqual([{ reason: "FRESHNESS" }, { reason: "FRESHNESS", cursor: ITEM.listingId }]);
    expect(screen.queryByRole("button", { name: l.loadMore })).toBeNull();
  });

  it("listingListView_emptyWithCursor_noMatchSoFarLoadMore: an empty answer with a cursor reads No match among the listings read so far. and offers Load more", async () => {
    const cursor = idOf(9);
    vi.mocked(getListings)
      .mockResolvedValueOnce(answered(listOf([], true, cursor)))
      .mockResolvedValueOnce(answered(listOf([ITEM])));

    renderView();

    expect(await screen.findByText(l.noMatchSoFar)).toBeTruthy();
    expect(screen.queryByText(l.empty)).toBeNull();
    expect(screen.queryByText(l.emptyFiltered)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: l.loadMore }));
    expect(await screen.findByRole("link", { name: ITEM.code })).toBeTruthy();
    expect(queries()).toEqual([{}, { cursor }]);
    expect(screen.queryByText(l.noMatchSoFar)).toBeNull();
  });

  it("listingListView_windowNotice_hasMoreWithoutCursor: more without a cursor shows both texts of the window notice and no Load more", async () => {
    vi.mocked(getListings).mockResolvedValue(answered(listOf([ITEM], true, null)));
    const view = renderView();
    expect(await screen.findByText("More listings may match than one answer reads.")).toBeTruthy();
    expect(
      screen.getByText(
        "These filters are applied when listings are read and reach further back: a state other than Archived, Shown, a reason other than Listing state, Reconfirmation due, and Takedown mark. A listing of yours also opens from its agreement's page while it is among that agreement's 20 newest listings.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: l.loadMore })).toBeNull();
    view.unmount();

    vi.mocked(getListings).mockResolvedValue(answered(listOf([ITEM], true, ITEM.listingId)));
    renderView();
    expect(await screen.findByRole("button", { name: l.loadMore })).toBeTruthy();
    expect(screen.queryByText(l.windowNotice)).toBeNull();
    expect(screen.queryByText(l.windowFilters)).toBeNull();
  });

  it("listingListView_emptyWindow_noMatchSoFarAndNotice: an empty answer that has more but no cursor reads No match among the listings read so far. with the window notice, never that there is no listing, and offers no Load more (SV-375)", async () => {
    vi.mocked(getListings).mockResolvedValue(answered(listOf([], true, null)));
    for (const query of ["", "visible=false"]) {
      address.query = query;
      const view = renderView();
      expect(await screen.findByText(l.noMatchSoFar)).toBeTruthy();
      expect(screen.getByText(l.windowNotice)).toBeTruthy();
      expect(screen.getByText(l.windowFilters)).toBeTruthy();
      expect(screen.queryByText(l.empty)).toBeNull();
      expect(screen.queryByText(l.emptyFiltered)).toBeNull();
      expect(screen.queryByRole("button", { name: l.loadMore })).toBeNull();
      view.unmount();
    }
  });

  it("listingListView_loadMoreCursorRefused_readsFirstAnswerAgain: a Load more answered 400 naming cursor reads the first answer again in place of the rows and says so", async () => {
    const fresh = item(3, "TD-9W4X-Y5ZA");
    vi.mocked(getListings)
      .mockResolvedValueOnce(answered(listOf([ITEM], true, ITEM.listingId)))
      .mockResolvedValueOnce(failed(400, [{ field: "cursor", message: "x" }]))
      .mockResolvedValueOnce(answered(listOf([fresh])));
    address.query = "visible=false";

    renderView();
    await screen.findByRole("link", { name: ITEM.code });
    fireEvent.click(screen.getByRole("button", { name: l.loadMore }));

    expect(await screen.findByText("The list changed and was read again from the newest listings.")).toBeTruthy();
    expect(rowCodes()).toEqual([fresh.code]);
    expect(queries()).toEqual([{ visible: false }, { visible: false, cursor: ITEM.listingId }, { visible: false }]);
    expect(screen.queryByText(l.loadFailed)).toBeNull();
  });

  it("listingListView_readAgainNotice_goneAfterAnotherFilter: the notice of a refused cursor belongs to that read: another filter and back reads the list anew without it (SV-375)", async () => {
    vi.mocked(getListings)
      .mockResolvedValueOnce(answered(listOf([ITEM], true, ITEM.listingId)))
      .mockResolvedValueOnce(failed(400, [{ field: "cursor", message: "x" }]))
      .mockResolvedValue(answered(listOf([ITEM])));
    address.query = "visible=false";
    const view = renderView();
    fireEvent.click(await screen.findByRole("button", { name: l.loadMore }));
    expect(await screen.findByText(l.readAgain)).toBeTruthy();

    address.query = "";
    view.rerender(viewTree());
    await waitFor(() => expect(getListings).toHaveBeenCalledTimes(4));
    await screen.findByRole("link", { name: ITEM.code });
    expect(screen.queryByText(l.readAgain)).toBeNull();

    address.query = "visible=false";
    view.rerender(viewTree());
    await waitFor(() => expect(getListings).toHaveBeenCalledTimes(5));
    await screen.findByRole("link", { name: ITEM.code });
    expect(screen.queryByText(l.readAgain)).toBeNull();
  });

  it("listingListView_readAgainNotice_goneAfterHidden: a person who opens a listing and comes back to the same filter reads the list as on a first visit, without the notice (SV-375)", async () => {
    vi.mocked(getListings)
      .mockResolvedValueOnce(answered(listOf([ITEM], true, ITEM.listingId)))
      .mockResolvedValueOnce(failed(400, [{ field: "cursor", message: "x" }]))
      .mockResolvedValue(answered(listOf([ITEM])));
    const tree = (mode: "visible" | "hidden") => <Activity mode={mode}>{viewTree()}</Activity>;
    const view = render(tree("visible"));
    fireEvent.click(await screen.findByRole("button", { name: l.loadMore }));
    expect(await screen.findByText(l.readAgain)).toBeTruthy();

    view.rerender(tree("hidden"));
    view.rerender(tree("visible"));

    await waitFor(() => expect(getListings).toHaveBeenCalledTimes(4));
    await screen.findByRole("link", { name: ITEM.code });
    expect(screen.queryByText(l.readAgain)).toBeNull();
  });

  it("listingListView_loadMoreFails_keepsRowsRetriesSameCursor: any other failure of Load more keeps the rows, and Try again sends the same cursor", async () => {
    const second = item(2, "TD-8P2Q-R4ST");
    vi.mocked(getListings)
      .mockResolvedValueOnce(answered(listOf([ITEM], true, ITEM.listingId)))
      .mockResolvedValueOnce({ ok: false, kind: "network" })
      .mockResolvedValueOnce(answered(listOf([second])));

    renderView();
    await screen.findByRole("link", { name: ITEM.code });
    fireEvent.click(screen.getByRole("button", { name: l.loadMore }));

    expect(await screen.findByText(l.loadFailed)).toBeTruthy();
    expect(rowCodes()).toEqual([ITEM.code]);
    fireEvent.click(screen.getByRole("button", { name: l.retry }));

    expect(await screen.findByRole("link", { name: second.code })).toBeTruthy();
    expect(rowCodes()).toEqual([ITEM.code, second.code]);
    expect(queries()).toEqual([{}, { cursor: ITEM.listingId }, { cursor: ITEM.listingId }]);
    expect(screen.queryByText(l.loadFailed)).toBeNull();
  });

  it("listingListView_filterChange_replacesAddressReadsFirst: each control replaces the address without scrolling, keeping the other filters, and the new address reads the first answer", async () => {
    vi.mocked(getListings).mockResolvedValue(answered(listOf([ITEM])));
    address.query = "reason=FRESHNESS";
    const view = renderView();
    await screen.findByRole("link", { name: ITEM.code });

    const cases: [string, string, string, ListingListQuery][] = [
      ["State", "PAUSED", "state=PAUSED&reason=FRESHNESS", { state: "PAUSED", reason: "FRESHNESS" }],
      ["Shown", "false", "visible=false&reason=FRESHNESS", { visible: false, reason: "FRESHNESS" }],
      ["Reason", "LISTING_STATE", "reason=LISTING_STATE", { reason: "LISTING_STATE" }],
      ["Reconfirmation", "false", "reason=FRESHNESS&reconfirmationDue=false", { reason: "FRESHNESS", reconfirmationDue: false }],
      ["Takedown mark", "true", "reason=FRESHNESS&takedownMarked=true", { reason: "FRESHNESS", takedownMarked: true }],
      [
        "Agreement ends from",
        "2027-01-01",
        "reason=FRESHNESS&agreementEndFrom=2027-01-01",
        { reason: "FRESHNESS", agreementEndFrom: "2027-01-01" },
      ],
      [
        "Agreement ends to",
        "2027-12-31",
        "reason=FRESHNESS&agreementEndTo=2027-12-31",
        { reason: "FRESHNESS", agreementEndTo: "2027-12-31" },
      ],
      ["Reason", "", "", {}],
    ];

    for (const [label, value, query, apiQuery] of cases) {
      router.replace.mockClear();
      vi.mocked(getListings).mockClear();

      fireEvent.change(screen.getByLabelText(label), { target: { value } });

      expect(router.replace).toHaveBeenCalledTimes(1);
      expect(router.replace).toHaveBeenCalledWith(query === "" ? PATH : `${PATH}?${query}`, { scroll: false });
      expect(router.push).not.toHaveBeenCalled();

      address.query = query;
      view.rerender(viewTree());
      await waitFor(() => expect(getListings).toHaveBeenCalledTimes(1));
      expect(getListings).toHaveBeenCalledWith(apiQuery);

      address.query = "reason=FRESHNESS";
      view.rerender(viewTree());
      await waitFor(() => expect(getListings).toHaveBeenLastCalledWith({ reason: "FRESHNESS" }));
      await screen.findByRole("link", { name: ITEM.code });
    }
  });

  it("listingListView_clearFilters_emptyAddress: the controls mirror the address, and Clear filters replaces it with the bare list address", async () => {
    vi.mocked(getListings).mockResolvedValue(answered(listOf([])));
    address.query =
      "state=PAUSED&visible=false&reason=FRESHNESS&reconfirmationDue=true&takedownMarked=false&agreementEndFrom=2027-01-01&agreementEndTo=2027-12-31";

    renderView();
    expect(await screen.findByText(l.emptyFiltered)).toBeTruthy();
    expect(getListings).toHaveBeenCalledWith({
      state: "PAUSED",
      visible: false,
      reason: "FRESHNESS",
      reconfirmationDue: true,
      takedownMarked: false,
      agreementEndFrom: "2027-01-01",
      agreementEndTo: "2027-12-31",
    });
    const valueOf = (label: string) => (screen.getByLabelText(label) as HTMLInputElement | HTMLSelectElement).value;
    expect([
      valueOf(f.state),
      valueOf(f.shown),
      valueOf(f.reason),
      valueOf(f.reconfirmation),
      valueOf(f.takedownMark),
      valueOf(f.endFrom),
      valueOf(f.endTo),
    ]).toEqual(["PAUSED", "false", "FRESHNESS", "true", "false", "2027-01-01", "2027-12-31"]);

    fireEvent.click(screen.getByRole("button", { name: f.clear }));

    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledWith(PATH, { scroll: false });
  });
});
