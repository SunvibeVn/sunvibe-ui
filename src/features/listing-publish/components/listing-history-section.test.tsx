import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, type Mock, type MockInstance, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";
import { runPendingEffects } from "@/lib/pending-effects.test-support";

import type { ListingHistory, ListingHistoryItem } from "../types";

// The edge only: the history read, so no request leaves the test.
vi.mock("../services/history-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/history-api")>()),
  getListingHistory: vi.fn(),
}));

import { getListingHistory } from "../services/history-api";

import { ListingHistorySection } from "./listing-history-section";

const h = en.ListingPublish.history;
const LISTING_ID = "01JG000000000000000000000L";
const CURSOR = "01JH000000000000000000000H";

const item = (over: Partial<ListingHistoryItem> & Pick<ListingHistoryItem, "action">): ListingHistoryItem => ({
  revisionNo: null,
  actorType: "STAFF",
  actorName: "Mai Pham",
  occurredAt: "2026-12-16T03:12:00Z",
  ...over,
});

/** Newest first, as the server answers: a takedown and a record whose actor is not named, a system row, two names. */
const ITEMS: ListingHistoryItem[] = [
  item({ action: "LISTING_TAKEN_DOWN", actorName: null, occurredAt: "2026-12-17T20:00:00Z" }),
  item({ action: "REVISION_PUT_LIVE_ON_APPROVAL", revisionNo: 2, actorType: "SYSTEM", actorName: null }),
  item({ action: "REVISION_APPROVED", revisionNo: 2, actorName: "Trần Thị Bích" }),
  item({ action: "FRESHNESS_RECORDED", actorName: null }),
  item({ action: "CREATED", revisionNo: 1 }),
];

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, replayed: false, data });
const http = (status: number, code: string): ApiResult<never> => ({ ok: false, kind: "http", status, code, fieldErrors: [] });
const page = (items: ListingHistoryItem[], nextCursor: string | null = null): ApiResult<ListingHistory> =>
  ok({ items, hasMore: nextCursor !== null, nextCursor });

/** A promise with its resolver, to hold an answer until the test lets it go. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

function element(refresh: number) {
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <ListingHistorySection listingId={LISTING_ID} refresh={refresh} />
    </NextIntlClientProvider>
  );
}

function renderSection(refresh = 0) {
  const view = render(element(refresh));
  return { ...view, rerenderWith: (next: number) => view.rerender(element(next)) };
}

const region = () => screen.getByRole("region", { name: h.title });
const heading = () => within(region()).getByRole("heading", { level: 2, name: h.title });
const rows = () => Array.from(region().querySelectorAll<HTMLElement>("ol > li"));

describe("ListingHistorySection (listing-publish US-10 AC-1, spec section 6, E06S16a-D6, D7, UT-4)", () => {
  beforeEach(() => {
    vi.mocked(getListingHistory).mockReset();
  });

  it("listingHistorySection_rows_labelRevisionActorTime: one ordered list in the answer's order; the label, Revision n only when given, the actor and the time", async () => {
    vi.mocked(getListingHistory).mockResolvedValueOnce(page(ITEMS));
    renderSection();

    await waitFor(() => expect(rows()).toHaveLength(5));
    expect(heading()).toBeTruthy();
    expect(region().querySelectorAll("ol")).toHaveLength(1);
    const [takenDown, system, approved, recorded, created] = rows();

    expect(within(takenDown).getByText(h.actions.LISTING_TAKEN_DOWN)).toBeTruthy();
    expect(within(takenDown).getByText(h.staff)).toBeTruthy();
    expect(takenDown.textContent).not.toMatch(/Revision/);
    // 20:00 UTC on the 17th is 3:00 AM on the 18th in Vietnam: a day UTC does not give.
    expect(within(takenDown).getByText(/^Dec 18, 2026, 3:00\sAM$/)).toBeTruthy();

    expect(within(system).getByText(h.actions.REVISION_PUT_LIVE_ON_APPROVAL)).toBeTruthy();
    expect(within(system).getByText("Revision 2")).toBeTruthy();
    expect(within(system).getByText(h.system)).toBeTruthy();
    expect(within(system).queryByText(h.staff)).toBeNull();

    expect(within(approved).getByText(h.actions.REVISION_APPROVED)).toBeTruthy();
    expect(within(approved).getByText("Revision 2")).toBeTruthy();
    expect(within(approved).getByText("Trần Thị Bích")).toBeTruthy();
    expect(within(approved).getByText(/^Dec 16, 2026, 10:12\sAM$/)).toBeTruthy();

    expect(within(recorded).getByText(h.actions.FRESHNESS_RECORDED)).toBeTruthy();
    expect(within(recorded).getByText(h.staff)).toBeTruthy();
    expect(recorded.textContent).not.toMatch(/Revision/);

    expect(within(created).getByText(h.actions.CREATED)).toBeTruthy();
    expect(within(created).getByText("Revision 1")).toBeTruthy();
    expect(within(created).getByText("Mai Pham")).toBeTruthy();
  });

  it("listingHistorySection_loadingAndEmpty_statusTexts: a status line while the first page reads; an empty answer says so, with no Load more", async () => {
    const first = deferred<ApiResult<ListingHistory>>();
    vi.mocked(getListingHistory).mockReturnValueOnce(first.promise);
    renderSection();

    expect(heading()).toBeTruthy();
    expect(within(region()).getByRole("status").textContent).toBe(h.loading);
    first.resolve(page([]));
    expect(await within(region()).findByText(h.empty)).toBeTruthy();
    expect(within(region()).queryByRole("status")).toBeNull();
    expect(within(region()).queryByRole("button", { name: h.loadMore })).toBeNull();
    expect(getListingHistory).toHaveBeenCalledTimes(1);
    expect(getListingHistory).toHaveBeenCalledWith(LISTING_ID, null);
  });

  it("listingHistorySection_loadMore_appendsWithCursor: Load more reads with the answer's cursor and appends the next page", async () => {
    const second = deferred<ApiResult<ListingHistory>>();
    vi.mocked(getListingHistory).mockResolvedValueOnce(page(ITEMS.slice(0, 2), CURSOR)).mockReturnValueOnce(second.promise);
    renderSection();

    fireEvent.click(await within(region()).findByRole("button", { name: h.loadMore }));
    expect(getListingHistory).toHaveBeenCalledTimes(2);
    expect(getListingHistory).toHaveBeenLastCalledWith(LISTING_ID, CURSOR);
    second.resolve(page(ITEMS.slice(2)));

    await waitFor(() => expect(rows()).toHaveLength(5));
    expect(within(rows()[0]).getByText(h.actions.LISTING_TAKEN_DOWN)).toBeTruthy();
    expect(within(rows()[1]).getByText(h.actions.REVISION_PUT_LIVE_ON_APPROVAL)).toBeTruthy();
    expect(within(rows()[2]).getByText(h.actions.REVISION_APPROVED)).toBeTruthy();
    expect(within(rows()[4]).getByText(h.actions.CREATED)).toBeTruthy();
    expect(within(region()).queryByRole("button", { name: h.loadMore })).toBeNull();
  });

  it("listingHistorySection_loadMoreFails_keepsRowsRetriesSameCursor: a failed next page keeps the rows; Try again reads the same cursor", async () => {
    vi.mocked(getListingHistory)
      .mockResolvedValueOnce(page(ITEMS.slice(0, 2), CURSOR))
      .mockResolvedValueOnce(http(500, "INTERNAL_ERROR"))
      .mockResolvedValueOnce(page(ITEMS.slice(2)));
    renderSection();

    fireEvent.click(await within(region()).findByRole("button", { name: h.loadMore }));
    expect(await within(region()).findByText(h.loadFailed)).toBeTruthy();
    expect(rows()).toHaveLength(2);
    fireEvent.click(within(region()).getByRole("button", { name: h.retry }));

    await waitFor(() => expect(rows()).toHaveLength(5));
    expect(getListingHistory).toHaveBeenCalledTimes(3);
    expect(getListingHistory).toHaveBeenNthCalledWith(3, LISTING_ID, CURSOR);
    expect(within(region()).queryByText(h.loadFailed)).toBeNull();
  });

  it("listingHistorySection_errorRetry_readsAgain: a failed first page says so with Try again, which reads the first page again", async () => {
    vi.mocked(getListingHistory).mockResolvedValueOnce(http(500, "INTERNAL_ERROR")).mockResolvedValueOnce(page(ITEMS));
    renderSection();

    expect(await within(region()).findByText(h.loadFailed)).toBeTruthy();
    expect(heading()).toBeTruthy();
    fireEvent.click(within(region()).getByRole("button", { name: h.retry }));

    expect(await within(region()).findByText(h.actions.CREATED)).toBeTruthy();
    expect(getListingHistory).toHaveBeenCalledTimes(2);
    expect(getListingHistory).toHaveBeenNthCalledWith(2, LISTING_ID, null);
    expect(within(region()).queryByText(h.loadFailed)).toBeNull();
  });

  it("listingHistorySection_sessionAnswer_headingOnly: signed out or unavailable, the session screens answer and the section keeps only its heading", async () => {
    for (const answer of [{ ok: false, kind: "signed-out" }, { ok: false, kind: "unavailable" }] as ApiResult<ListingHistory>[]) {
      vi.mocked(getListingHistory).mockResolvedValueOnce(answer);
      const view = renderSection();

      await waitFor(() => expect(within(region()).queryByRole("status")).toBeNull());
      expect(region().textContent).toBe(h.title);
      view.unmount();
    }
  });

  it("listingHistorySection_refresh_readsFirstPage: a re-read of the listing page reads the first page again and shows it", async () => {
    vi.mocked(getListingHistory).mockResolvedValueOnce(page(ITEMS.slice(2))).mockResolvedValueOnce(page(ITEMS));
    const view = renderSection(0);

    await waitFor(() => expect(rows()).toHaveLength(3));
    view.rerenderWith(1);

    await waitFor(() => expect(rows()).toHaveLength(5));
    expect(within(rows()[0]).getByText(h.actions.LISTING_TAKEN_DOWN)).toBeTruthy();
    expect(getListingHistory).toHaveBeenCalledTimes(2);
    expect(getListingHistory).toHaveBeenNthCalledWith(2, LISTING_ID, null);
  });
});

describe("ListingHistorySection at the History link's address (E06S16a-D11, UT-11)", () => {
  const address = window.location.href;
  let scrollIntoView: Mock<Element["scrollIntoView"]>;
  let focus: MockInstance<HTMLElement["focus"]>;

  beforeEach(() => {
    vi.mocked(getListingHistory).mockReset();
    // jsdom has no scrollIntoView.
    scrollIntoView = vi.fn<Element["scrollIntoView"]>();
    Element.prototype.scrollIntoView = scrollIntoView;
    focus = vi.spyOn(HTMLElement.prototype, "focus");
  });

  afterEach(() => {
    focus.mockRestore();
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    window.history.replaceState(null, "", address);
  });

  it("listingHistorySection_atHistoryHash_scrollsOnceFocusesHeading: at #history the section scrolls itself into view once and its heading takes the focus", () => {
    vi.mocked(getListingHistory).mockReturnValueOnce(deferred<ApiResult<ListingHistory>>().promise);
    window.location.hash = "#history";
    renderSection();

    const section = region();
    expect(section.id).toBe("history");
    expect(section.classList.contains("scroll-mt-2")).toBe(true);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });
    expect(scrollIntoView.mock.contexts[0]).toBe(section);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(focus.mock.contexts[0]).toBe(heading());
    expect(document.activeElement).toBe(heading());
  });

  it("listingHistorySection_firstPageAnswers_sameHeadingStillFocused: the first page's answer keeps the same heading, still focused, with no second scroll or focus", async () => {
    const first = deferred<ApiResult<ListingHistory>>();
    vi.mocked(getListingHistory).mockReturnValueOnce(first.promise);
    window.location.hash = "#history";
    renderSection();
    const focused = heading();
    expect(document.activeElement).toBe(focused);

    first.resolve(page(ITEMS));
    await waitFor(() => expect(rows()).toHaveLength(5));
    runPendingEffects();

    expect(heading()).toBe(focused);
    expect(document.activeElement).toBe(focused);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it("listingHistorySection_refreshAfterFocusMoved_noScrollNoFocus: after the focus moves on, a re-read and its answer neither scroll nor take the focus", async () => {
    vi.mocked(getListingHistory).mockResolvedValueOnce(page(ITEMS.slice(2))).mockResolvedValueOnce(page(ITEMS));
    window.location.hash = "#history";
    const view = renderSection(0);
    await waitFor(() => expect(rows()).toHaveLength(3));
    const elsewhere = document.createElement("button");
    document.body.append(elsewhere);
    try {
      elsewhere.focus();
      focus.mockClear();
      scrollIntoView.mockClear();

      view.rerenderWith(1);
      await waitFor(() => expect(rows()).toHaveLength(5));
      runPendingEffects();

      expect(getListingHistory).toHaveBeenCalledTimes(2);
      expect(scrollIntoView).not.toHaveBeenCalled();
      expect(focus).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(elsewhere);
    } finally {
      // The focus leaves with it, so no later case starts away from the body.
      elsewhere.remove();
    }
  });

  it("listingHistorySection_otherOrNoHash_nothing: with no hash, or another one, nothing scrolls and the focus stays on the body", async () => {
    for (const hash of ["", "#revisions"]) {
      vi.mocked(getListingHistory).mockResolvedValueOnce(page(ITEMS));
      window.location.hash = hash;
      const view = renderSection();
      await waitFor(() => expect(rows()).toHaveLength(5));
      runPendingEffects();

      expect(scrollIntoView).not.toHaveBeenCalled();
      expect(focus).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(document.body);
      view.unmount();
    }
  });
});
