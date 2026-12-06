import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { ListingTakedownMark, ListingTakedownMarks } from "../types";

// The edge only: the marks read, so no request leaves the test.
vi.mock("../services/takedown-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/takedown-api")>()),
  getListingTakedownMarks: vi.fn(),
  getListingEarlierListings: vi.fn(),
}));

import { getListingEarlierListings, getListingTakedownMarks } from "../services/takedown-api";

import { type TakedownMarksRead, TakedownMarkSection } from "./takedown-mark-section";

const m = en.ListingPublish.takedownMarks;
const LISTING_ID = "01JG000000000000000000000L";

/** Taken down at 16:00 Vietnam time for a complaint. */
const MARK: ListingTakedownMark = {
  listingCode: "TD-7K2M-9QXP",
  reasonGroup: "COMPLAINT",
  note: "Hàng xóm phản ánh.",
  takenDownAt: "2026-11-29T09:00:00Z",
  takenDownByName: "Lê Văn Bình",
};

const ok = (data: ListingTakedownMarks): ApiResult<ListingTakedownMarks> => ({ ok: true, status: 200, replayed: false, data });
const http = (status: number, code: string): ApiResult<ListingTakedownMarks> => ({ ok: false, kind: "http", status, code, fieldErrors: [] });

/** A promise with its resolver, to hold an answer until the test lets it go. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

function element(refresh: number, read?: TakedownMarksRead) {
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <TakedownMarkSection listingId={LISTING_ID} refresh={refresh} read={read} />
    </NextIntlClientProvider>
  );
}

function renderSection(refresh = 0, read?: TakedownMarksRead) {
  const view = render(element(refresh, read));
  return { ...view, rerenderWith: (next: number, nextRead?: TakedownMarksRead) => view.rerender(element(next, nextRead)) };
}

const region = () => screen.getByRole("region", { name: m.title });

describe("TakedownMarkSection (listing-publish US-1 AC-6, US-4 AC-2, spec section 6, E06S9-D10, D14, SU-5)", () => {
  beforeEach(() => {
    vi.mocked(getListingTakedownMarks).mockReset();
    vi.mocked(getListingEarlierListings).mockReset();
  });

  it("takedownMarkSection_states_loadingErrorRetry: its own heading, loading, then the error with Try again reading again", async () => {
    const first = deferred<ApiResult<ListingTakedownMarks>>();
    vi.mocked(getListingTakedownMarks).mockReturnValueOnce(first.promise).mockResolvedValueOnce(ok({ count: 1, detailsShown: false, marks: [] }));
    renderSection();

    expect(within(region()).getByRole("heading", { level: 2, name: m.title })).toBeTruthy();
    expect(within(region()).getByRole("status").textContent).toBe(m.loading);
    first.resolve(http(500, "INTERNAL_ERROR"));
    expect(await within(region()).findByText(m.loadError)).toBeTruthy();
    fireEvent.click(within(region()).getByRole("button", { name: m.retry }));
    expect(await within(region()).findByText(m.sale)).toBeTruthy();
    expect(getListingTakedownMarks).toHaveBeenCalledTimes(2);
    expect(getListingTakedownMarks).toHaveBeenCalledWith(LISTING_ID);
  });

  it("takedownMarkSection_nothing_404SessionOrZero: nothing for the one 404, a session answer and a count of 0", async () => {
    for (const answer of [http(404, "NOT_FOUND"), { ok: false, kind: "signed-out" }, ok({ count: 0, detailsShown: true, marks: [] })] as ApiResult<ListingTakedownMarks>[]) {
      vi.mocked(getListingTakedownMarks).mockResolvedValueOnce(answer);
      const { container, unmount } = renderSection();
      await waitFor(() => expect(container.textContent).toBe(""));
      unmount();
    }
  });

  it("takedownMarkSection_sale_sentenceOnly: the assigned Sale reads the one sentence and no detail", async () => {
    vi.mocked(getListingTakedownMarks).mockResolvedValueOnce(ok({ count: 2, detailsShown: false, marks: [] }));
    renderSection();
    expect(await within(region()).findByText(m.sale)).toBeTruthy();
    expect(within(region()).queryAllByRole("listitem")).toEqual([]);
  });

  it("takedownMarkSection_details_oneLinePerMarkNoteAsText: a reviewer or a manager reads one line per mark: code, group, time and who, and the note exactly as typed", async () => {
    const note = "<b>x</b> https://example.test";
    const second: ListingTakedownMark = { ...MARK, listingCode: "TD-8P2Q-R4ST", reasonGroup: "SUSPECTED_FRAUD", note, takenDownAt: "2026-11-29T10:00:00Z" };
    vi.mocked(getListingTakedownMarks).mockResolvedValueOnce(ok({ count: 2, detailsShown: true, marks: [MARK, second] }));
    renderSection();

    await within(region()).findByText(/^TD-7K2M-9QXP/);
    const items = within(region()).getAllByRole("listitem");
    expect(items.length).toBe(2);
    expect(within(items[0]!).getByText(/^TD-7K2M-9QXP · Complaint · Nov 29, 2026, 4:00\sPM · by Lê Văn Bình$/)).toBeTruthy();
    expect(within(items[0]!).getByText(MARK.note)).toBeTruthy();
    expect(within(items[1]!).getByText(/^TD-8P2Q-R4ST · Suspected fraud · Nov 29, 2026, 5:00\sPM · by Lê Văn Bình$/)).toBeTruthy();
    expect(region().querySelector("b")).toBeNull();
    expect(region().querySelector("a")).toBeNull();
    expect(within(items[1]!).getByText(note)).toBeTruthy();
    expect(within(region()).queryByText(m.sale)).toBeNull();
  });

  it("takedownMarkSection_markWithoutName_byStaffMember: a mark whose actor the directory names nobody reads 'by a staff member', never an id (Review Focus 5)", async () => {
    vi.mocked(getListingTakedownMarks).mockResolvedValueOnce(ok({ count: 1, detailsShown: true, marks: [{ ...MARK, takenDownByName: null }] }));
    renderSection();
    expect(await within(region()).findByText(/^TD-7K2M-9QXP · Complaint · Nov 29, 2026, 4:00\sPM · by a staff member$/)).toBeTruthy();
  });

  it("takedownMarkSection_refresh_readsAgainWithoutLoading: a new refresh reads the marks again, keeping what is shown until the answer", async () => {
    const reread = deferred<ApiResult<ListingTakedownMarks>>();
    vi.mocked(getListingTakedownMarks).mockResolvedValueOnce(ok({ count: 1, detailsShown: false, marks: [] })).mockReturnValueOnce(reread.promise);
    const { rerenderWith, container } = renderSection();
    expect(await within(region()).findByText(m.sale)).toBeTruthy();

    rerenderWith(1);
    await waitFor(() => expect(getListingTakedownMarks).toHaveBeenCalledTimes(2));
    expect(within(region()).queryByRole("status")).toBeNull();
    expect(within(region()).getByText(m.sale)).toBeTruthy();
    reread.resolve(ok({ count: 0, detailsShown: false, marks: [] }));
    await waitFor(() => expect(container.textContent).toBe(""));
  });

  it("takedownMarkSection_readGiven_rendersItReadsNothing: with the page's read given, the section shows that read and calls no read itself; its Try again asks the page", async () => {
    const onRetry = vi.fn<() => void>();
    const { rerenderWith } = renderSection(0, { result: null, onRetry });
    expect(within(region()).getByRole("status").textContent).toBe(m.loading);
    rerenderWith(0, { result: http(500, "INTERNAL_ERROR"), onRetry });
    fireEvent.click(within(region()).getByRole("button", { name: m.retry }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    rerenderWith(0, { result: ok({ count: 1, detailsShown: true, marks: [MARK] }), onRetry });
    expect(within(region()).getByText(/^TD-7K2M-9QXP · Complaint/)).toBeTruthy();
    expect(getListingTakedownMarks).not.toHaveBeenCalled();
    expect(getListingEarlierListings).not.toHaveBeenCalled();
  });
});
