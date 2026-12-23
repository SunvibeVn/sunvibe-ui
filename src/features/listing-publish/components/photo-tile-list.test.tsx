import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ComponentProps } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import en from "@/i18n/messages/en.json";

import type { PhotoTile } from "../lib/photo-model";
import type { PhotoImageResult } from "../services/photo-image-transport";

// The edge only: the image read, so no request leaves the test.
vi.mock("../services/photo-image-transport", () => ({ getListingPhotoImage: vi.fn() }));

import { getListingPhotoImage } from "../services/photo-image-transport";

import { PhotoTileList } from "./photo-tile-list";

// jsdom has the dialog element but not its methods (as archive-dialog.test.tsx does), and no object URLs.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
    this.querySelector("button")?.focus();
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
  let made = 0;
  URL.createObjectURL = () => `blob:${(made += 1)}`;
  URL.revokeObjectURL = () => undefined;
});

const JPEG: PhotoImageResult = { ok: true, status: 200, replayed: false, data: new Blob(["x"], { type: "image/jpeg" }) };
const BUDGET: PhotoImageResult = { ok: false, kind: "http", status: 429, code: "RATE_LIMITED", fieldErrors: [{ field: "budget", message: "x" }] };
const BUDGET_SENTENCE = "You have opened many photos this hour. Try again in the next hour.";

const tileOf = (number: number, patch: Partial<PhotoTile> = {}): PhotoTile => ({
  photoId: `P${number}`,
  number,
  labelKey: "photos.labels.LIVING_ROOM",
  caption: null,
  capturedOn: "Dec 21, 2026",
  photographer: { key: "photos.staffMember" },
  statusKey: "photos.statuses.READY",
  noteKey: null,
  cover: false,
  notCovered: false,
  hasContent: true,
  showable: true,
  ...patch,
});
const READY_PHOTOS = [tileOf(1), tileOf(2)];
const CHECKED = tileOf(3, { statusKey: "photos.statuses.RECEIVED", showable: false });

function show(tiles: readonly PhotoTile[], actions?: ComponentProps<typeof PhotoTileList>["actions"]) {
  const list = (shown: readonly PhotoTile[]) => (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <h2 id="photos-heading">Photos of the page</h2>
      <PhotoTileList listingId="L1" tiles={shown} serving labelledBy="photos-heading" actions={actions} />
    </NextIntlClientProvider>
  );
  const view = render(list(tiles));
  return { container: view.container, rerenderWith: (next: readonly PhotoTile[]) => view.rerender(list(next)) };
}
const pictures = (container: HTMLElement) => within(container).queryAllByRole("img").map((picture) => [picture.getAttribute("alt"), picture.getAttribute("src")]);
const settle = () => act(async () => undefined);
const asked = () => vi.mocked(getListingPhotoImage).mock.calls.map(([, photoId, variant]) => `${photoId} ${variant}`);
const button = (name: string) => screen.queryByRole("button", { name });

describe("PhotoTileList (listing-publish E06-S13, spec section 6, E06S13-P20, P22, S13-AC-9, AC-19)", () => {
  beforeEach(() => {
    vi.mocked(getListingPhotoImage).mockReset().mockResolvedValue(JPEG);
  });

  it("photoTileList_openByKey_previewAskedFocusBackOnClose: 'Open photo' is a button of its own beside the picture; pressing it reads the preview into a dialog, and closing gives the focus back; opened again, nothing is read anew", async () => {
    show(READY_PHOTOS);
    await settle();
    expect(screen.getAllByRole("img").map((picture) => picture.getAttribute("alt"))).toEqual(["Living room, photo 1", "Living room, photo 2"]);
    expect(asked()).toEqual(["P1 thumbnail", "P2 thumbnail"]);
    const open = button("Open photo 2") as HTMLButtonElement;
    expect([open.tagName, open.tabIndex, open.textContent]).toEqual(["BUTTON", 0, "Open photo"]);
    open.focus();
    // Enter and Space press a button through its click.
    fireEvent.click(open);
    const dialog = screen.getByRole("dialog", { name: "Living room, photo 2" });
    expect(within(dialog).getByRole("status").textContent).toBe("Loading the photo…");
    await settle();
    expect(asked().slice(2)).toEqual(["P2 preview"]);
    expect(within(dialog).getByRole("img", { name: "Living room, photo 2" })).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect([screen.queryByRole("dialog"), document.activeElement === open]).toEqual([null, true]);
    fireEvent.click(open);
    await settle();
    expect([within(screen.getByRole("dialog")).queryAllByRole("img").length, asked().length]).toEqual([1, 3]);
  });

  it("photoTileList_closedOrGone_previewNotReadOnReturn: a preview that was closed, or whose photo left the list, is not read again when the browser brings the page back; an open one is (SV-425)", async () => {
    const { rerenderWith } = show(READY_PHOTOS);
    await settle();
    const comeBack = async () => {
      vi.mocked(getListingPhotoImage).mockClear();
      act(() => void window.dispatchEvent(new Event("pagehide")));
      act(() => void window.dispatchEvent(new Event("pageshow")));
      await settle();
      return asked();
    };
    fireEvent.click(button("Open photo 2") as HTMLButtonElement);
    await settle();
    expect(await comeBack()).toEqual(["P1 thumbnail", "P2 thumbnail", "P2 preview"]);

    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
    expect(await comeBack()).toEqual(["P1 thumbnail", "P2 thumbnail"]);

    fireEvent.click(button("Open photo 2") as HTMLButtonElement);
    await settle();
    rerenderWith([tileOf(1)]);
    await settle();
    rerenderWith(READY_PHOTOS);
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(await comeBack()).toEqual(["P1 thumbnail", "P2 thumbnail"]);
  });

  it("photoTileList_onlyReadyPhotos_askedAndOpenable: only a ready photo is read and can be opened; its button comes before the commands of the tile, and the list carries its name", async () => {
    show([...READY_PHOTOS, CHECKED], (tile) => <button type="button">{`Remove ${tile.number}`}</button>);
    await settle();
    expect(asked()).toEqual(["P1 thumbnail", "P2 thumbnail"]);
    const tiles = within(screen.getByRole("list", { name: "Photos of the page" })).getAllByRole("listitem");
    expect(tiles.map((tile) => within(tile).queryAllByRole("button").map((stop) => stop.getAttribute("aria-label") ?? stop.textContent))).toEqual([
      ["Open photo 1", "Remove 1"],
      ["Open photo 2", "Remove 2"],
      ["Remove 3"],
    ]);
  });

  it("photoTileList_budgetUsed_oneSentenceAboveTiles: with the hour's budget used up the list says so once above its tiles, whose frames stay empty; a preview refused for the budget says so in the dialog", async () => {
    vi.mocked(getListingPhotoImage).mockResolvedValue(BUDGET);
    show(READY_PHOTOS);
    expect(screen.queryByText(BUDGET_SENTENCE)).toBeNull();
    await settle();
    const sentence = screen.getByText(BUDGET_SENTENCE);
    expect(sentence.compareDocumentPosition(screen.getByRole("list")) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(within(screen.getByRole("list")).queryByText(BUDGET_SENTENCE)).toBeNull();

    fireEvent.click(button("Open photo 1") as HTMLButtonElement);
    await settle();
    expect(within(screen.getByRole("dialog")).getByRole("status").textContent).toBe(BUDGET_SENTENCE);
    // Another press asks for the preview again.
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
    const before = asked().length;
    fireEvent.click(button("Open photo 1") as HTMLButtonElement);
    await settle();
    expect(asked().slice(before)).toEqual(["P1 preview"]);
  });

  it("photoTileList_photoGoneWhileOpen_dialogCloses: the dialog goes with its photo, by a list read again, and does not open by itself when the photo is back", async () => {
    const { rerenderWith } = show(READY_PHOTOS);
    await settle();
    fireEvent.click(button("Open photo 2") as HTMLButtonElement);
    await settle();
    expect(screen.queryByRole("dialog")).not.toBeNull();
    rerenderWith([tileOf(1)]);
    expect(screen.queryByRole("dialog")).toBeNull();
    rerenderWith(READY_PHOTOS);
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("photoTileList_photoLoadedByAnotherList_pictureAndDialogAtOnce: a list that opens after another one loaded the photo shows the same picture, no empty frame, and its dialog the larger one, not 'Loading'; nothing is read anew", async () => {
    const earlier = show(READY_PHOTOS);
    await settle();
    fireEvent.click(button("Open photo 2") as HTMLButtonElement);
    await settle();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
    const [, second] = pictures(earlier.container);

    const later = show([tileOf(2)]);
    expect(pictures(later.container)).toEqual([second]);
    fireEvent.click(within(later.container).getByRole("button", { name: "Open photo 2" }));
    const dialog = screen.getByRole("dialog", { name: "Living room, photo 2" });
    expect(within(dialog).queryByText("Loading the photo…")).toBeNull();
    expect(within(dialog).getByRole("img", { name: "Living room, photo 2" })).toBeTruthy();
    expect(asked()).toEqual(["P1 thumbnail", "P2 thumbnail", "P2 preview"]);
  });

  it("photoTileList_gainsPhotoOfAnotherList_pictureAtOnce: a list that is read again and now has a photo that another list shows already gets its picture at once, with no further read", async () => {
    const whole = show(READY_PHOTOS);
    const part = show([tileOf(2)]);
    await settle();
    part.rerenderWith(READY_PHOTOS);
    expect(pictures(part.container)).toEqual(pictures(whole.container));
    expect([pictures(part.container).length, asked().length]).toEqual([2, 2]);
  });
});
