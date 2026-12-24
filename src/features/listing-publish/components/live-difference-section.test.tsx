import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import { type PhotoListRead, photosModel } from "../lib/photo-model";
import type { ListingLiveDifference, ListingLiveRevision, ListingPhotoItem, ListingRevisionPhotos } from "../types";

// The edges only: the live difference read, the live revision's photo list and the images, so no request leaves the test.
vi.mock("../services/publication-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/publication-api")>()),
  getListingRevisionLiveDifference: vi.fn(),
}));
vi.mock("../services/photo-api", () => ({ getListingRevisionPhotos: vi.fn() }));
vi.mock("../services/photo-image-transport", () => ({ getListingPhotoImage: vi.fn(() => new Promise<never>(() => undefined)) }));

import { getListingRevisionPhotos } from "../services/photo-api";
import { getListingRevisionLiveDifference } from "../services/publication-api";

import { LiveDifferenceSection } from "./live-difference-section";

const l = en.ListingPublish.liveDifference;
const LISTING_ID = "01JG000000000000000000000L";

const LIVE: ListingLiveRevision = {
  revisionNo: 2,
  wentLiveAt: "2026-11-22T03:00:00Z",
  title: '<b>Rẻ</b> <a href="https://example.com">xem</a>',
  description: "<img src=x onerror=alert(1)>\nGần chợ.",
  features: {
    furnishing: null,
    airConditioner: true,
    waterHeater: false,
    fridge: false,
    washingMachine: null,
    kitchen: null,
    balcony: false,
    elevator: false,
    motorbikeParking: false,
    carParking: false,
    internet: false,
    pets: null,
    noSharedLandlord: false,
    flexibleHours: false,
  },
  terms: {
    source: "IN_EFFECT",
    pendingStartDate: null,
    capturedAt: "2026-11-21T02:00:00Z",
    terms: {
      monthlyRent: { amount: 4500000, currency: "VND", unit: "MONTH" },
      deposit: { basis: "MONTHS", months: 2, amount: null, currency: null },
      minimumTermMonths: 6,
      paymentPeriodMonths: 1,
      mandatoryFees: [],
    },
  },
};

const ok = (data: ListingLiveDifference): ApiResult<ListingLiveDifference> => ({ ok: true, status: 200, replayed: false, data });
const http = (status: number, code: string): ApiResult<ListingLiveDifference> => ({ ok: false, kind: "http", status, code, fieldErrors: [] });
const compared = (changedParts: ListingLiveDifference["changedParts"]) => ok({ revisionNo: 3, comparison: "COMPARED", live: LIVE, changedParts, photos: null });

/** A promise with its resolver, to hold an answer until the test lets it go. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

function element(rereadAttempt: number, photos?: PhotoListRead) {
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <LiveDifferenceSection listingId={LISTING_ID} revisionNo={3} rereadAttempt={rereadAttempt} photos={photos} />
    </NextIntlClientProvider>
  );
}

function renderSection(rereadAttempt = 0) {
  const view = render(element(rereadAttempt));
  return { ...view, rerenderWith: (next: number) => view.rerender(element(next)) };
}

const region = () => screen.getByRole("region", { name: l.title });

describe("LiveDifferenceSection (listing-publish US-4 AC-2, spec section 6, E06S6-D12, D13)", () => {
  beforeEach(() => {
    vi.mocked(getListingRevisionLiveDifference).mockReset();
  });

  it("liveDifferenceSection_compared_changedPartsAndLiveValuesAsText: the live revision and its time, the changed parts in the answer's order, and each changed part's live value as text only; no change says so", async () => {
    vi.mocked(getListingRevisionLiveDifference).mockResolvedValueOnce(compared(["TITLE", "DESCRIPTION", "TERMS"]));
    const view = renderSection();

    expect(await within(region()).findByText(/^Live revision 2, live since Nov 22, 2026, 10:00\sAM\.$/)).toBeTruthy();
    expect(getListingRevisionLiveDifference).toHaveBeenCalledWith(LISTING_ID, 3);
    expect(within(region()).getByText("Changed: Title, Description, Terms")).toBeTruthy();
    expect(within(region()).getByText(LIVE.title)).toBeTruthy();
    expect(within(region()).getByText((_, node) => node?.textContent === LIVE.description && node.tagName === "DD")).toBeTruthy();
    expect(within(region()).getByText("Rent: 4,500,000 VND / month")).toBeTruthy();
    // The features did not change: their live value is not shown.
    expect(within(region()).queryByText("Air conditioner")).toBeNull();
    expect(region().querySelector("b, a, img")).toBeNull();
    view.unmount();

    vi.mocked(getListingRevisionLiveDifference).mockResolvedValueOnce(compared(["FEATURES"]));
    const features = renderSection();
    expect(await within(region()).findByText("Changed: Features")).toBeTruthy();
    expect(within(region()).getByText("Air conditioner")).toBeTruthy();
    expect(within(region()).queryByText(LIVE.title)).toBeNull();
    features.unmount();

    vi.mocked(getListingRevisionLiveDifference).mockResolvedValueOnce(compared([]));
    renderSection();
    expect(await within(region()).findByText(l.noChange)).toBeTruthy();
    expect(within(region()).queryByText(/^Changed:/)).toBeNull();
  });

  it("liveDifferenceSection_noLiveAndIsLive_sentences: no live revision and the asked revision being the live one each say so", async () => {
    vi.mocked(getListingRevisionLiveDifference).mockResolvedValueOnce(ok({ revisionNo: 3, comparison: "NO_LIVE_REVISION", live: null, changedParts: [], photos: null }));
    const view = renderSection();
    expect(await within(region()).findByText(l.noLive)).toBeTruthy();
    view.unmount();

    vi.mocked(getListingRevisionLiveDifference).mockResolvedValueOnce(ok({ revisionNo: 3, comparison: "IS_LIVE_REVISION", live: null, changedParts: [], photos: null }));
    renderSection();
    expect(await within(region()).findByText(l.isLive)).toBeTruthy();
    expect(region().textContent).toBe(`${l.title}${l.isLive}`);
  });

  it("liveDifferenceSection_rereadAttempt_readsAgainWithoutLoading: each re-read of the page reads again in place, keeping what it shows; after an approval that put the asked revision live it says so without a loading state", async () => {
    const reread = deferred<ApiResult<ListingLiveDifference>>();
    vi.mocked(getListingRevisionLiveDifference).mockResolvedValueOnce(compared(["TITLE"])).mockReturnValueOnce(reread.promise);
    const { rerenderWith } = renderSection();
    expect(await within(region()).findByText("Changed: Title")).toBeTruthy();

    rerenderWith(1);
    await waitFor(() => expect(getListingRevisionLiveDifference).toHaveBeenCalledTimes(2));
    expect(within(region()).queryByRole("status")).toBeNull();
    expect(within(region()).getByText("Changed: Title")).toBeTruthy();

    reread.resolve(ok({ revisionNo: 3, comparison: "IS_LIVE_REVISION", live: null, changedParts: [], photos: null }));
    expect(await within(region()).findByText(l.isLive)).toBeTruthy();
    expect(within(region()).queryByText("Changed: Title")).toBeNull();
    expect(within(region()).queryByRole("status")).toBeNull();
  });

  it("liveDifferenceSection_error_retryLine: loading, then a failed read says so with Try again, which reads again; nothing at all for the one 404", async () => {
    const first = deferred<ApiResult<ListingLiveDifference>>();
    vi.mocked(getListingRevisionLiveDifference).mockReturnValueOnce(first.promise).mockResolvedValueOnce(compared([]));
    const view = renderSection();

    expect(within(region()).getByRole("status").textContent).toBe(l.loading);
    first.resolve(http(500, "INTERNAL_ERROR"));
    expect(await within(region()).findByText(l.loadError)).toBeTruthy();
    fireEvent.click(within(region()).getByRole("button", { name: en.ListingPublish.review.retry }));
    expect(await within(region()).findByText(l.noChange)).toBeTruthy();
    expect(getListingRevisionLiveDifference).toHaveBeenCalledTimes(2);
    view.unmount();

    vi.mocked(getListingRevisionLiveDifference).mockResolvedValueOnce(http(404, "NOT_FOUND"));
    const { container } = renderSection();
    await waitFor(() => expect(container.textContent).toBe(""));
  });
});

describe("LiveDifferenceSection and the photos (listing-publish E06-S13, US-4 AC-2, spec section 6, S13-AC-10)", () => {
  const ADDED = "Added photos:";
  const REMOVED = "Removed photos, from the live revision:";
  const COVER = "The cover changed";
  const ORDER = "The order changed";
  const PHOTO: ListingPhotoItem = {
    photoId: "P1",
    status: "READY",
    rejectionReason: null,
    processingDelayed: false,
    spaceLabel: "LIVING_ROOM",
    caption: null,
    capturedOn: "2026-12-21",
    photographerId: "S1",
    photographerName: null,
    addedAt: "2026-12-21T03:00:00Z",
    uploadDeadline: null,
    sizeBytes: 4,
    cover: false,
  };
  /** A list whose photos carry their id as caption, so a tile says which photo it shows. */
  const listOf = (...photoIds: string[]): ApiResult<ListingRevisionPhotos> => ({
    ok: true,
    status: 200,
    replayed: false,
    data: {
      revisionNo: 3,
      photos: photoIds.map((photoId) => ({ ...PHOTO, photoId, caption: `photo ${photoId}` })),
      consent: { interior: true, exterior: true, advertisingAllowed: true },
      limit: 20,
      mayUpload: false,
      intakePaused: false,
      servingEnabled: true,
    },
  });
  const FAILED: ApiResult<ListingRevisionPhotos> = { ok: false, kind: "http", status: 500, code: "INTERNAL_ERROR", fieldErrors: [] };
  /** The page's read of the asked revision's photos. */
  const handed = (patch: Partial<PhotoListRead> = {}): PhotoListRead => ({
    model: photosModel(listOf("P1", "P2", "P3")),
    outdated: false,
    retry: "none",
    onRetry: () => undefined,
    ...patch,
  });
  const NO_CHANGE = { addedPhotoIds: [], removedPhotoIds: [], coverChanged: false, orderChanged: false };
  const difference = (photos: Partial<NonNullable<ListingLiveDifference["photos"]>>) =>
    ok({ revisionNo: 3, comparison: "COMPARED", live: LIVE, changedParts: ["TITLE", "PHOTOS"], photos: { ...NO_CHANGE, ...photos } });
  /** Renders the section and waits for the difference, which always names the title too, and for the answers after it. */
  async function shown(photos: Parameters<typeof difference>[0], read?: PhotoListRead) {
    vi.mocked(getListingRevisionLiveDifference).mockResolvedValueOnce(difference(photos));
    const view = render(element(0, read));
    expect(await within(region()).findByText("Changed: Title, Photos")).toBeTruthy();
    await act(async () => undefined);
    return view;
  }
  /** The photos of the list of that name, each as its caption and its number; null with no such list. */
  const photosOf = (name: string) => {
    const list = within(region()).queryByRole("list", { name });
    if (list === null) return null;
    return within(list)
      .getAllByRole("listitem")
      .map((tile) => [within(tile).getByText(/^photo P\d$/).textContent, within(tile).getByRole("button").getAttribute("aria-label")]);
  };

  beforeEach(() => {
    vi.mocked(getListingRevisionLiveDifference).mockReset();
    vi.mocked(getListingRevisionPhotos).mockReset();
  });

  it("liveDifference_addedAndRemoved_tilesFromTheirOwnLists: the added photos come from the list the page read, the removed ones from the live revision's own, each under its number there; only the removed ones wait for that read", async () => {
    const live = deferred<ApiResult<ListingRevisionPhotos>>();
    vi.mocked(getListingRevisionPhotos).mockReturnValueOnce(live.promise);
    await shown({ addedPhotoIds: ["P3"], removedPhotoIds: ["P9"] }, handed());
    expect([photosOf(ADDED), photosOf(REMOVED)]).toEqual([[["photo P3", "Open photo 3"]], null]);
    expect(within(region()).getByText(REMOVED)).toBeTruthy();
    expect(within(region()).getByRole("status").textContent).toBe("Loading the photos…");
    expect(within(region()).getByText(LIVE.title)).toBeTruthy();

    await act(async () => live.resolve(listOf("P1", "P9")));
    expect([photosOf(ADDED), photosOf(REMOVED)]).toEqual([[["photo P3", "Open photo 3"]], [["photo P9", "Open photo 2"]]]);
    expect(vi.mocked(getListingRevisionPhotos).mock.calls).toEqual([[LISTING_ID, 2]]);
  });

  it("liveDifference_noRemovedPhoto_liveListNotRead: with no removed photo the live revision's list is not read, and only what changed has its words", async () => {
    vi.mocked(getListingRevisionPhotos).mockReturnValue(new Promise(() => undefined));
    await shown({ addedPhotoIds: ["P2", "P3"] }, handed());
    expect(photosOf(ADDED)).toEqual([
      ["photo P2", "Open photo 2"],
      ["photo P3", "Open photo 3"],
    ]);
    for (const words of [REMOVED, COVER, ORDER]) expect(within(region()).queryByText(words)).toBeNull();
    expect(getListingRevisionPhotos).not.toHaveBeenCalled();
  });

  it("liveDifference_liveListFails_restShownWithTryAgain: when the live revision's list cannot be read its part alone says so; 'Try again' reads that list alone, and the focus stays in the section", async () => {
    vi.mocked(getListingRevisionPhotos).mockResolvedValueOnce(FAILED).mockResolvedValueOnce(listOf("P9"));
    await shown({ addedPhotoIds: ["P3"], removedPhotoIds: ["P9"], orderChanged: true }, handed());
    expect(within(region()).getByRole("alert").textContent).toBe("The photos could not be loaded.");
    expect([photosOf(ADDED), photosOf(REMOVED)]).toEqual([[["photo P3", "Open photo 3"]], null]);
    for (const text of [LIVE.title, ORDER]) expect(within(region()).getByText(text)).toBeTruthy();

    const tryAgain = within(region()).getByRole("button", { name: "Try again" });
    tryAgain.focus();
    await act(async () => fireEvent.click(tryAgain));
    expect([within(region()).queryByRole("alert"), photosOf(REMOVED)]).toEqual([null, [["photo P9", "Open photo 1"]]]);
    expect(document.activeElement).toBe(within(region()).getByRole("heading", { name: l.title }));
    expect([vi.mocked(getListingRevisionPhotos).mock.calls.length, vi.mocked(getListingRevisionLiveDifference).mock.calls.length]).toEqual([2, 1]);
  });

  it("liveDifference_liveListReadAgainFails_staysOutdated: when the page reads again in place the removed photos stay until the live revision's list answers, and a failure says that they may be out of date", async () => {
    vi.mocked(getListingRevisionPhotos).mockResolvedValueOnce(listOf("P9")).mockResolvedValueOnce(FAILED);
    const view = await shown({ removedPhotoIds: ["P9"] }, handed());
    expect([photosOf(REMOVED), within(region()).queryByRole("alert")]).toEqual([[["photo P9", "Open photo 1"]], null]);
    vi.mocked(getListingRevisionLiveDifference).mockResolvedValueOnce(difference({ removedPhotoIds: ["P9"] }));
    await act(async () => view.rerender(element(1, handed())));
    expect(within(region()).getByRole("alert").textContent).toBe("The list could not be refreshed. What you see may be out of date.");
    expect(photosOf(REMOVED)).toEqual([["photo P9", "Open photo 1"]]);
  });

  it("liveDifference_coverAndOrder_sentences: another cover and another order each have their sentence, alone or together", async () => {
    for (const [coverChanged, orderChanged] of [
      [true, true],
      [true, false],
      [false, true],
    ] as const) {
      const view = await shown({ coverChanged, orderChanged }, handed());
      expect([COVER, ORDER].map((sentence) => within(region()).queryByText(sentence) !== null)).toEqual([coverChanged, orderChanged]);
      expect([ADDED, REMOVED].map((words) => within(region()).queryByText(words))).toEqual([null, null]);
      view.unmount();
    }
  });

  it("liveDifference_askedListNotThere_plainLineNoButton: while the page's list loads or after it failed, the added photos have that line alone; 'Try again' is in the photos section", async () => {
    for (const [model, line] of [
      [null, "Loading the photos…"],
      [{ kind: "error" }, "The photos could not be loaded."],
    ] as const) {
      const view = await shown({ addedPhotoIds: ["P3"] }, handed({ model }));
      expect([within(region()).getByText(ADDED).nextElementSibling?.textContent, photosOf(ADDED)]).toEqual([line, null]);
      expect(["status", "alert", "button"].map((role) => within(region()).queryByRole(role))).toEqual([null, null, null]);
      view.unmount();
    }
  });
});
