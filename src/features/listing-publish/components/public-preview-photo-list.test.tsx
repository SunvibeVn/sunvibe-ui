import { act, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import en from "@/i18n/messages/en.json";

import type { PhotoImageResult } from "../services/photo-image-transport";
import type { ListingPublicPreview } from "../types";

// The edge only: the image read, so no request leaves the test.
vi.mock("../services/photo-image-transport", () => ({ getListingPhotoImage: vi.fn() }));

import { getListingPhotoImage } from "../services/photo-image-transport";

import { PublicPreviewPhotoList } from "./public-preview-photo-list";

type Photos = ListingPublicPreview["photos"];

const JPEG: PhotoImageResult = { ok: true, status: 200, replayed: false, data: new Blob(["x"], { type: "image/jpeg" }) };
const http = (status: number, code: string, field?: string): PhotoImageResult => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: field === undefined ? [] : [{ field, message: "x" }],
});
const BUDGET_SENTENCE = "You have opened many photos this hour. Try again in the next hour.";

const KITCHEN = { photoId: "P2", cover: false, caption: "Kitchen with a window" };
const BEDROOM = { photoId: "P1", cover: true, caption: null };
/** In the order of the answer, which is not the order of the ids. */
const PHOTOS: Photos = [KITCHEN, BEDROOM];

const created: string[] = [];
const revoked: string[] = [];

function show(photos: Photos) {
  const list = (shown: Photos) => (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <PublicPreviewPhotoList listingId="L1" photos={shown} />
    </NextIntlClientProvider>
  );
  const view = render(list(photos));
  return { rerenderWith: (next: Photos) => view.rerender(list(next)) };
}

const settle = () => act(async () => undefined);
const list = () => screen.getByRole("list");
const items = () => within(list()).getAllByRole("listitem");
const pictures = () => within(list()).queryAllByRole("img").map((picture) => [picture.getAttribute("alt"), picture.getAttribute("src")]);
const asked = () => vi.mocked(getListingPhotoImage).mock.calls.map(([listingId, photoId, variant]) => `${listingId} ${photoId} ${variant}`);

describe("PublicPreviewPhotoList (listing-publish E06-S14, spec section 6, S14-AC-23)", () => {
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

  it("publicPreviewPhotoList_photos_thumbnailCoverCaptionInOrder: each photo in the order of the answer with its thumbnail, read once, its number as the alternative text, 'Cover' on the cover alone and its caption; nothing to press or follow", async () => {
    show(PHOTOS);
    await settle();
    expect(pictures()).toEqual([
      ["Photo 1", "blob:1"],
      ["Photo 2", "blob:2"],
    ]);
    expect(asked()).toEqual(["L1 P2 thumbnail", "L1 P1 thumbnail"]);
    // All the text of an item: no space, photographer or status is said.
    expect(items().map((item) => item.textContent)).toEqual(["Kitchen with a window", "Cover"]);
    expect([within(list()).queryAllByRole("button"), within(list()).queryAllByRole("link")]).toEqual([[], []]);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("publicPreviewPhotoList_caption_plainText: a caption shows as typed, no markup or address of it becomes an element, and a long word breaks; a photo without a caption has no paragraph", async () => {
    show([{ photoId: "P1", cover: true, caption: "<b>x</b> https://example.test" }, { ...KITCHEN, caption: null }]);
    await settle();
    const [first, second] = items();
    const caption = within(first as HTMLElement).getByText("<b>x</b> https://example.test");
    expect(caption.className).toContain("break-words");
    expect([caption.childElementCount, list().querySelector("b, a")]).toEqual([0, null]);
    expect((second as HTMLElement).querySelector("p")).toBeNull();
  });

  it("publicPreviewPhotoList_loadingOrUnreadable_frameAsThePhotoList: the frame is empty while the image is read, and says what the photo list says when it cannot be shown", async () => {
    let answer: (result: PhotoImageResult) => void = () => undefined;
    vi.mocked(getListingPhotoImage)
      .mockReturnValueOnce(new Promise<PhotoImageResult>((done) => (answer = done)))
      .mockResolvedValueOnce(http(404, "NOT_FOUND"));
    show([{ ...KITCHEN, caption: null }, { ...BEDROOM, cover: false }]);
    await settle();
    expect(pictures()).toEqual([]);
    expect(items().map((item) => item.textContent)).toEqual(["", en.ListingPublish.photos.images.unshowable]);

    answer(http(503, "MEDIA_SERVING_DISABLED"));
    await settle();
    expect(items().map((item) => item.textContent)).toEqual([en.ListingPublish.photos.images.unavailable, en.ListingPublish.photos.images.unshowable]);
    expect(pictures()).toEqual([]);
  });

  it("publicPreviewPhotoList_budgetUsed_oneSentenceAboveTheList: with the hour's budget used up the list says so once, above its items, whose frames stay empty", async () => {
    vi.mocked(getListingPhotoImage).mockResolvedValue(http(429, "RATE_LIMITED", "budget"));
    show(PHOTOS);
    expect(screen.queryByRole("status")).toBeNull();
    await settle();
    const sentence = screen.getByRole("status");
    expect(sentence.textContent).toBe(BUDGET_SENTENCE);
    expect(sentence.compareDocumentPosition(list()) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(items().map((item) => item.textContent)).toEqual(["Kitchen with a window", "Cover"]);
    expect(pictures()).toEqual([]);
  });

  it("publicPreviewPhotoList_photoLeft_itsImageGone: a photo that a later answer leaves out goes with its image, and the other keeps its own without a further read", async () => {
    const { rerenderWith } = show(PHOTOS);
    await settle();
    rerenderWith([{ ...KITCHEN, cover: true }]);
    await settle();
    expect(pictures()).toEqual([["Photo 1", "blob:1"]]);
    expect(items().map((item) => item.textContent)).toEqual(["CoverKitchen with a window"]);
    expect([revoked, asked().length]).toEqual([["blob:2"], 2]);
  });
});
