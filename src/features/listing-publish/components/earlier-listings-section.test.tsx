import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { ListingEarlierListing, ListingEarlierListings } from "../types";

// The edge only: the earlier-listings read, so no request leaves the test.
vi.mock("../services/takedown-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/takedown-api")>()),
  getListingEarlierListings: vi.fn(),
}));

import { getListingEarlierListings } from "../services/takedown-api";

import { EarlierListingsSection } from "./earlier-listings-section";

const e = en.ListingPublish.earlierListings;
const LISTING_ID = "01JG000000000000000000000L";

/** Archived when its agreement ended, the archive stored at 11:00 Vietnam time; one open takedown at 16:00 the day before. */
const EARLIER: ListingEarlierListing = {
  code: "TD-7K2M-9QXP",
  unitCode: null,
  state: "ARCHIVED",
  archive: { reasonGroup: "AGREEMENT_ENDED", archivedAt: "2026-11-30T04:00:00Z" },
  takedowns: [
    { reasonGroup: "COMPLAINT", note: "Hàng xóm phản ánh.", takenDownAt: "2026-11-29T09:00:00Z", takenDownByName: "Lê Văn Bình", reinstated: false, markHandled: false },
  ],
  moreTakedowns: false,
};
const OTHER_UNIT: ListingEarlierListing = {
  code: "TD-9A1B-C2DE",
  unitCode: "A-102",
  state: "URGENTLY_UNPUBLISHED",
  archive: null,
  takedowns: [
    { reasonGroup: "SUSPECTED_FRAUD", note: "Ảnh lấy từ tin khác.", takenDownAt: "2026-11-28T03:00:00Z", takenDownByName: null, reinstated: false, markHandled: false },
  ],
  moreTakedowns: false,
};
const EMPTY: ListingEarlierListings = { earlier: [], hasMoreEarlier: false, otherUnits: [], hasMoreOtherUnits: false };

const ok = (data: ListingEarlierListings): ApiResult<ListingEarlierListings> => ({ ok: true, status: 200, replayed: false, data });
const http = (status: number, code: string): ApiResult<ListingEarlierListings> => ({ ok: false, kind: "http", status, code, fieldErrors: [] });

/** A promise with its resolver, to hold an answer until the test lets it go. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

function element(refresh: number) {
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <EarlierListingsSection listingId={LISTING_ID} refresh={refresh} />
    </NextIntlClientProvider>
  );
}

function renderSection(refresh = 0) {
  const view = render(element(refresh));
  return { ...view, rerenderWith: (next: number) => view.rerender(element(next)) };
}

const region = () => screen.getByRole("region", { name: e.title });

describe("EarlierListingsSection (listing-publish US-4 AC-2, spec section 6, E06S9-D12, D14, SU-6)", () => {
  beforeEach(() => {
    vi.mocked(getListingEarlierListings).mockReset();
  });

  it("earlierListingsSection_states_loadingErrorRetryNone: its own heading, loading, the error with Try again reading again, and nothing for the one 404 or a session answer", async () => {
    const first = deferred<ApiResult<ListingEarlierListings>>();
    vi.mocked(getListingEarlierListings).mockReturnValueOnce(first.promise).mockResolvedValueOnce(ok(EMPTY));
    const view = renderSection();

    expect(within(region()).getByRole("heading", { level: 2, name: e.title })).toBeTruthy();
    expect(within(region()).getByRole("status").textContent).toBe(e.loading);
    first.resolve(http(500, "INTERNAL_ERROR"));
    expect(await within(region()).findByText(e.loadError)).toBeTruthy();
    fireEvent.click(within(region()).getByRole("button", { name: e.retry }));
    expect(await within(region()).findByText(e.empty)).toBeTruthy();
    expect(getListingEarlierListings).toHaveBeenCalledTimes(2);
    expect(getListingEarlierListings).toHaveBeenCalledWith(LISTING_ID);
    view.unmount();

    for (const answer of [http(404, "NOT_FOUND"), { ok: false, kind: "signed-out" }] as ApiResult<ListingEarlierListings>[]) {
      vi.mocked(getListingEarlierListings).mockResolvedValueOnce(answer);
      const { container, unmount } = renderSection();
      await waitFor(() => expect(container.textContent).toBe(""));
      unmount();
    }
  });

  it("earlierListingsSection_bothLists_linesAndTakedowns: the earlier listings of the unit and the other units' listings, each with its state, archive and takedowns, under their own headings", async () => {
    const handled: ListingEarlierListing = {
      ...EARLIER,
      code: "TD-8P2Q-R4ST",
      archive: { reasonGroup: "UNIT_LET", archivedAt: "2026-11-28T02:00:00Z" },
      takedowns: [{ ...EARLIER.takedowns[0]!, markHandled: true }],
    };
    const quiet: ListingEarlierListing = { ...EARLIER, code: "TD-3C4D-E5FG", state: "UNPUBLISHED", archive: null, takedowns: [] };
    vi.mocked(getListingEarlierListings).mockResolvedValueOnce(ok({ ...EMPTY, earlier: [EARLIER, handled, quiet], otherUnits: [OTHER_UNIT] }));
    renderSection();

    const earlier = await within(region()).findByRole("list", { name: e.earlier });
    const [first, second, third] = within(earlier).getAllByRole("listitem").filter((item) => item.parentElement === earlier);
    expect(within(first!).getByText(/^TD-7K2M-9QXP · Archived · The agreement ended · stored Nov 30, 2026, 11:00\sAM$/)).toBeTruthy();
    expect(within(first!).getByText(/^Complaint · Nov 29, 2026, 4:00\sPM · by Lê Văn Bình · Not handled yet$/)).toBeTruthy();
    expect(within(first!).getByText("Hàng xóm phản ánh.")).toBeTruthy();
    expect(within(second!).getByText(/^TD-8P2Q-R4ST · Archived · The unit is let · archived Nov 28, 2026, 9:00\sAM$/)).toBeTruthy();
    expect(within(second!).getByText(/ · Handled at an approval$/)).toBeTruthy();
    expect(within(third!).getByText("TD-3C4D-E5FG · Unpublished")).toBeTruthy();
    expect(within(third!).getByText(e.noTakedown)).toBeTruthy();

    const others = within(region()).getByRole("list", { name: e.otherUnits });
    expect(within(others).getByText("Unit A-102 · TD-9A1B-C2DE · Urgently unpublished")).toBeTruthy();
    expect(within(others).getByText(/^Suspected fraud · Nov 28, 2026, 10:00\sAM · by a staff member · Not handled yet$/)).toBeTruthy();
    expect(within(region()).queryByText(e.empty)).toBeNull();
  });

  it("earlierListingsSection_flags_theirSentences: the three bound flags each read their sentence; with both lists empty the empty sentence still shows the flags", async () => {
    vi.mocked(getListingEarlierListings).mockResolvedValueOnce(ok({ earlier: [{ ...EARLIER, moreTakedowns: true }], hasMoreEarlier: true, otherUnits: [OTHER_UNIT], hasMoreOtherUnits: true }));
    const view = renderSection();
    expect(await within(region()).findByText(e.moreEarlier)).toBeTruthy();
    expect(within(region()).getByText(e.moreOtherUnits)).toBeTruthy();
    expect(within(region()).getByText(e.moreTakedowns)).toBeTruthy();
    view.unmount();

    vi.mocked(getListingEarlierListings).mockResolvedValueOnce(ok({ ...EMPTY, hasMoreOtherUnits: true }));
    renderSection();
    expect(await within(region()).findByText(e.empty)).toBeTruthy();
    expect(within(region()).getByText(e.moreOtherUnits)).toBeTruthy();
    expect(within(region()).queryByText(e.moreEarlier)).toBeNull();
    expect(within(region()).queryByRole("list")).toBeNull();
  });

  it("earlierListingsSection_textOnly: notes and names holding markup and an address are shown as text, with no element or link of their own", async () => {
    const markup = "<b>x</b> https://example.test";
    vi.mocked(getListingEarlierListings).mockResolvedValueOnce(
      ok({ ...EMPTY, earlier: [{ ...EARLIER, takedowns: [{ ...EARLIER.takedowns[0]!, note: markup, takenDownByName: "<i>y</i>" }] }] }),
    );
    renderSection();
    await within(region()).findByText(markup);
    expect(region().querySelector("b, i, a")).toBeNull();
    expect(within(region()).getByText(/ · by <i>y<\/i> · /)).toBeTruthy();
  });

  it("earlierListingsSection_refresh_readsAgainWithoutLoading: a new refresh reads again, keeping what is shown until the answer", async () => {
    const reread = deferred<ApiResult<ListingEarlierListings>>();
    vi.mocked(getListingEarlierListings).mockResolvedValueOnce(ok(EMPTY)).mockReturnValueOnce(reread.promise);
    const { rerenderWith } = renderSection();
    expect(await within(region()).findByText(e.empty)).toBeTruthy();
    rerenderWith(1);
    await waitFor(() => expect(getListingEarlierListings).toHaveBeenCalledTimes(2));
    expect(within(region()).queryByRole("status")).toBeNull();
    reread.resolve(ok({ ...EMPTY, earlier: [EARLIER] }));
    expect(await within(region()).findByRole("list", { name: e.earlier })).toBeTruthy();
  });
});
