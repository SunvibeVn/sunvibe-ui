import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PhotoImageResult } from "../services/photo-image-transport";

// The edge only: the image read, so no request leaves the test.
vi.mock("../services/photo-image-transport", () => ({ getListingPhotoImage: vi.fn() }));

import { getListingPhotoImage } from "../services/photo-image-transport";

import { usePhotoImages } from "./use-photo-images";

const LISTING = "L1";
const JPEG: PhotoImageResult = { ok: true, status: 200, replayed: false, data: new Blob(["x"], { type: "image/jpeg" }) };
const BUDGET: PhotoImageResult = { ok: false, kind: "http", status: 429, code: "RATE_LIMITED", fieldErrors: [{ field: "budget", message: "x" }] };

type Props = { photoIds: readonly string[]; serving: boolean };
const show = (photoIds: readonly string[], serving = true) =>
  renderHook((props: Props) => usePhotoImages(LISTING, props.photoIds, props.serving), { initialProps: { photoIds, serving } });

const settle = () => act(async () => undefined);
const asked = () => vi.mocked(getListingPhotoImage).mock.calls.map(([listingId, photoId, variant]) => `${listingId} ${photoId} ${variant}`);

const created: string[] = [];
const revoked: string[] = [];
const alive = () => created.filter((url) => !revoked.includes(url));

describe("usePhotoImages (listing-publish E06-S13, spec section 6, E06S13-P13, S13-AC-19)", () => {
  beforeEach(() => {
    created.length = 0;
    revoked.length = 0;
    // jsdom has no object URLs.
    URL.createObjectURL = () => {
      created.push(`blob:${created.length + 1}`);
      return created[created.length - 1];
    };
    URL.revokeObjectURL = (url) => void revoked.push(url);
    vi.mocked(getListingPhotoImage).mockReset().mockResolvedValue(JPEG);
  });

  it("usePhotoImages_unmount_lastHolderRevokes: the thumbnails are asked for by themselves, one URL for all lists of the page; the URLs go with the last list that shows them", async () => {
    const section = show(["A", "B"]);
    const difference = show(["B"]);
    await settle();
    expect(asked()).toEqual([`${LISTING} A thumbnail`, `${LISTING} B thumbnail`]);
    expect(section.result.current.imageOf("B", "thumbnail")).toEqual({ kind: "ready", url: "blob:2" });
    expect(difference.result.current.imageOf("B", "thumbnail")).toEqual({ kind: "ready", url: "blob:2" });
    // Not of this list.
    expect(difference.result.current.imageOf("A", "thumbnail")).toBeNull();
    // The same photos in another order, as a list read again gives them, are not read again.
    section.rerender({ photoIds: ["B", "A"], serving: true });
    await settle();
    expect(asked()).toHaveLength(2);

    section.unmount();
    expect(alive()).toEqual(["blob:2"]);
    difference.unmount();
    expect(alive()).toEqual([]);
  });

  it("usePhotoImages_laterList_imagesOfTheEarlierOneAtOnce: a list that opens after another one loaded a photo shows its thumbnail and its preview at once, by the same URLs and with no further read", async () => {
    const earlier = show(["A", "B"]);
    await settle();
    act(() => earlier.result.current.want("B", "preview"));
    await settle();
    expect(asked()).toEqual([`${LISTING} A thumbnail`, `${LISTING} B thumbnail`, `${LISTING} B preview`]);

    const later = show(["B"]);
    expect(later.result.current.imageOf("B", "thumbnail")).toEqual({ kind: "ready", url: "blob:2" });
    expect(later.result.current.imageOf("B", "preview")).toEqual({ kind: "ready", url: "blob:3" });
    act(() => later.result.current.want("B", "preview"));
    await settle();
    expect(later.result.current.imageOf("B", "preview")).toEqual({ kind: "ready", url: "blob:3" });
    expect([asked().length, created.length]).toEqual([3, 3]);
  });

  it("usePhotoImages_laterListBudgetUsed_saysSoAtOnce: a list that opens after the hour's budget was used up says so at once and asks for nothing", async () => {
    vi.mocked(getListingPhotoImage).mockResolvedValue(BUDGET);
    show(["A"]);
    await settle();
    const later = show(["A"]);
    expect([later.result.current.budgetUsed, asked().length]).toEqual([true, 1]);
  });

  it("usePhotoImages_servingOff_nothingAskedReadsUnavailable: with serving off nothing is asked, not by a press either, and each photo of the list reads unavailable; what was shown before is revoked", async () => {
    const { result, rerender } = show(["A"], false);
    act(() => result.current.want("A", "preview"));
    await settle();
    expect(asked()).toEqual([]);
    expect([result.current.imageOf("A", "thumbnail"), result.current.imageOf("A", "preview"), result.current.imageOf("Z", "thumbnail")]).toEqual([
      { kind: "unavailable" },
      { kind: "unavailable" },
      null,
    ]);

    // Serving is back in a later list, and off again in the next.
    rerender({ photoIds: ["A"], serving: true });
    await settle();
    expect(asked()).toEqual([`${LISTING} A thumbnail`, `${LISTING} A preview`]);
    expect(alive()).toHaveLength(2);
    rerender({ photoIds: ["A"], serving: false });
    await settle();
    expect([alive(), result.current.imageOf("A", "thumbnail")]).toEqual([[], { kind: "unavailable" }]);
  });

  it("usePhotoImages_pageHideAndShow_revokedThenAskedAgain: a page the browser puts away holds no image; back on it, the thumbnails and the image a person asked for last are read again", async () => {
    const { result } = show(["A", "B"]);
    await settle();
    act(() => result.current.want("B", "preview"));
    await settle();
    expect(alive()).toHaveLength(3);
    act(() => void window.dispatchEvent(new Event("pagehide")));
    expect(alive()).toEqual([]);
    expect(result.current.imageOf("A", "thumbnail")).toBeNull();

    vi.mocked(getListingPhotoImage).mockClear();
    act(() => void window.dispatchEvent(new Event("pageshow")));
    await settle();
    expect(asked()).toEqual([`${LISTING} A thumbnail`, `${LISTING} B thumbnail`, `${LISTING} B preview`]);
    expect([result.current.imageOf("A", "thumbnail")?.kind, result.current.imageOf("B", "preview")?.kind]).toEqual(["ready", "ready"]);
  });

  it("usePhotoImages_closedPreview_notAskedAgain: an image the person closed is not read again when the page comes back or serving does; the thumbnails are (SV-425)", async () => {
    const { result, rerender } = show(["A"]);
    await settle();
    act(() => result.current.want("A", "preview"));
    await settle();
    act(() => result.current.forget());

    vi.mocked(getListingPhotoImage).mockClear();
    act(() => void window.dispatchEvent(new Event("pagehide")));
    act(() => void window.dispatchEvent(new Event("pageshow")));
    await settle();
    expect(asked()).toEqual([`${LISTING} A thumbnail`]);

    rerender({ photoIds: ["A"], serving: false });
    await settle();
    vi.mocked(getListingPhotoImage).mockClear();
    rerender({ photoIds: ["A"], serving: true });
    await settle();
    expect(asked()).toEqual([`${LISTING} A thumbnail`]);
  });

  it("usePhotoImages_budget_listReadAgainAsksNothing: with the hour's budget used up the list says so, and reading the list again asks for no image, nor for the preview the budget refused; a new press does", async () => {
    vi.mocked(getListingPhotoImage).mockResolvedValue(BUDGET);
    const { result, rerender } = show(["A"]);
    expect(result.current.budgetUsed).toBe(false);
    await settle();
    expect(result.current.budgetUsed).toBe(true);
    act(() => result.current.want("A", "preview"));
    await settle();
    expect(result.current.imageOf("A", "preview")).toEqual({ kind: "budget" });
    rerender({ photoIds: ["A", "B"], serving: true });
    await settle();
    expect(asked()).toEqual([`${LISTING} A thumbnail`, `${LISTING} A preview`]);
    act(() => result.current.want("A", "preview"));
    expect(asked()).toHaveLength(3);
    await settle();
  });
});
