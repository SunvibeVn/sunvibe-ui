import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { PhotoTile } from "../lib/photo-model";

// The edge only: the command, so no request leaves the test.
vi.mock("../services/photo-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/photo-api")>()),
  arrangeListingPhotos: vi.fn(),
}));

import { arrangeListingPhotos } from "../services/photo-api";

import { PhotoArrangementForm } from "./photo-arrangement-form";

const LISTING_ID = "01JG000000000000000000000L";
const SAVED: ApiResult<unknown> = { ok: true, status: 204, replayed: false, data: undefined };
const http = (status: number, code: string): ApiResult<unknown> => ({ ok: false, kind: "http", status, code, fieldErrors: [] });

const tile = (photoId: string, number: number, labelKey: PhotoTile["labelKey"], caption: string | null = null): PhotoTile => ({
  photoId,
  number,
  labelKey,
  caption,
  capturedOn: "Dec 21, 2026",
  photographer: { key: "photos.staffMember" },
  statusKey: "photos.statuses.READY",
  noteKey: null,
  cover: false,
  notCovered: false,
  hasContent: true,
  showable: true,
});
const TILES = [tile("A", 1, "photos.labels.LIVING_ROOM", "Phòng khách"), tile("B", 2, "photos.labels.KITCHEN"), tile("C", 3, "photos.labels.BALCONY")];

/** Lets every answer already given reach the screen. */
const settle = () => act(async () => new Promise<void>((done) => setTimeout(done, 0)));

function renderForm(coverPhotoId: string | null = null) {
  const ends = { onSaved: vi.fn<() => void>(), onListChanged: vi.fn<() => void>(), onCancel: vi.fn<() => void>(), onUnknown: vi.fn<() => void>() };
  const form = (tiles: readonly PhotoTile[], cover: string | null) => (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <PhotoArrangementForm
        listingId={LISTING_ID}
        revisionNo={2}
        tiles={tiles}
        initial={{ photoIds: tiles.map(({ photoId }) => photoId), coverPhotoId: cover }}
        {...ends}
      />
    </NextIntlClientProvider>
  );
  const view = render(form(TILES, coverPhotoId));
  return { ...ends, rerenderWith: (tiles: readonly PhotoTile[], cover: string | null) => view.rerender(form(tiles, cover)) };
}
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const radio = (name: string) => screen.getByRole("radio", { name }) as HTMLInputElement;
const rows = () => screen.getAllByRole("listitem").map((row) => [...row.querySelectorAll("p")].map((line) => line.textContent));
const sent = () => vi.mocked(arrangeListingPhotos).mock.calls;

describe("PhotoArrangementForm (listing-publish E06-S13, spec section 6, E06S13-P20, S13-AC-1, AC-2, AC-19)", () => {
  beforeEach(() => {
    vi.mocked(arrangeListingPhotos).mockReset().mockResolvedValue(SAVED);
  });

  it("photoArrangementForm_moveAndCover_oneRequest: the photos in the list's order with their cover; two moves and another cover are sent once, as one list, and the section hears that it is saved", async () => {
    const { onSaved, onListChanged } = renderForm("A");
    expect(rows()).toEqual([["Living room, photo 1", "Phòng khách"], ["Kitchen, photo 2"], ["Balcony, photo 3"]]);
    expect([radio("Cover: Living room, photo 1").checked, radio("Cover: Kitchen, photo 2").checked]).toEqual([true, false]);
    fireEvent.click(button("Move up: Balcony, photo 3"));
    fireEvent.click(button("Move down: Living room, photo 1"));
    expect(rows()).toEqual([["Balcony, photo 1"], ["Living room, photo 2", "Phòng khách"], ["Kitchen, photo 3"]]);
    fireEvent.click(radio("Cover: Kitchen, photo 3"));
    expect(sent()).toEqual([]);
    fireEvent.click(button("Save"));
    expect(button("Saving…").disabled).toBe(true);
    await settle();
    expect(sent()).toEqual([[LISTING_ID, 2, { photoIds: ["C", "A", "B"], coverPhotoId: "B" }]]);
    expect([onSaved.mock.calls.length, onListChanged.mock.calls.length]).toEqual([1, 0]);
  });

  it("photoArrangementForm_doubleSave_oneRequest: two presses of Save in one moment send one request, and nothing can be changed while it runs", async () => {
    let answer: (result: ApiResult<unknown>) => void = () => undefined;
    vi.mocked(arrangeListingPhotos).mockReturnValueOnce(new Promise((done) => (answer = done)));
    const { onSaved } = renderForm();
    act(() => {
      button("Save").click();
      button("Save").click();
    });
    await settle();
    expect(sent()).toHaveLength(1);
    const controls = [...screen.getAllByRole("button"), ...screen.getAllByRole("radio")] as (HTMLButtonElement | HTMLInputElement)[];
    expect(controls.filter((control) => !control.disabled)).toEqual([]);
    answer(SAVED);
    await settle();
    expect([sent().length, onSaved.mock.calls.length]).toEqual([1, 1]);
  });

  it("photoArrangementForm_moveToTheTop_focusStaysOnThePhoto: the focus follows the photo that moved; at an end, where the pressed button is disabled, it is on the other button of the same photo", () => {
    renderForm();
    const press = (name: string) => {
      button(name).focus();
      fireEvent.click(button(name));
      return document.activeElement?.getAttribute("aria-label");
    };
    expect(press("Move up: Balcony, photo 3")).toBe("Move up: Balcony, photo 2");
    expect(press("Move up: Balcony, photo 2")).toBe("Move down: Balcony, photo 1");
    expect(button("Move up: Balcony, photo 1").disabled).toBe(true);
    expect(press("Move down: Balcony, photo 1")).toBe("Move down: Balcony, photo 2");
    expect(press("Move down: Balcony, photo 2")).toBe("Move up: Balcony, photo 3");
    expect(button("Move down: Balcony, photo 3").disabled).toBe(true);
  });

  it("photoArrangementForm_listChangesWhileOpen_keepsItsPhotos: a list read again while the form is open changes neither its photos nor what was arranged", async () => {
    const { rerenderWith } = renderForm("A");
    fireEvent.click(button("Move up: Kitchen, photo 2"));
    rerenderWith([TILES[2], tile("D", 2, "photos.labels.BEDROOM")], "D");
    expect(rows()).toEqual([["Kitchen, photo 1"], ["Living room, photo 2", "Phòng khách"], ["Balcony, photo 3"]]);
    fireEvent.click(button("Save"));
    await settle();
    expect(sent()).toEqual([[LISTING_ID, 2, { photoIds: ["B", "A", "C"], coverPhotoId: "A" }]]);
  });

  it("photoArrangementForm_photoListChanged_tellsTheSection: a list that is not the Draft's photos any more is told to the section, which closes the form and says so", async () => {
    vi.mocked(arrangeListingPhotos).mockResolvedValueOnce(http(409, "PHOTO_LIST_CHANGED"));
    const { onSaved, onListChanged } = renderForm();
    fireEvent.click(button("Save"));
    await settle();
    expect([onListChanged.mock.calls.length, onSaved.mock.calls.length, screen.queryByRole("alert")]).toEqual([1, 0, null]);
  });

  it("photoArrangementForm_otherRefusal_sentenceValuesKept: any other refusal reads its sentence, which takes the focus, and keeps the order and the cover for the next Save", async () => {
    vi.mocked(arrangeListingPhotos).mockResolvedValueOnce(http(409, "REVISION_NOT_DRAFT")).mockResolvedValueOnce({ ok: false, kind: "network" });
    const { onSaved, onListChanged, onUnknown } = renderForm();
    fireEvent.click(button("Move up: Kitchen, photo 2"));
    fireEvent.click(radio("Cover: Balcony, photo 3"));
    for (const sentence of ["This revision is no longer a draft.", "We could not tell whether the change was saved. Check the page before you try again."]) {
      fireEvent.click(button("Save"));
      await settle();
      const alert = screen.getByRole("alert");
      expect([alert.textContent, document.activeElement?.contains(alert)]).toEqual([sentence, true]);
      expect(rows()[0]).toEqual(["Kitchen, photo 1"]);
      expect(radio("Cover: Balcony, photo 3").checked).toBe(true);
    }
    fireEvent.click(button("Save"));
    await settle();
    expect(sent().map(([, , body]) => body)).toEqual(Array.from({ length: 3 }, () => ({ photoIds: ["B", "A", "C"], coverPhotoId: "C" })));
    // Only the answer that never came asks for the list again (SV-523).
    expect([onSaved.mock.calls.length, onListChanged.mock.calls.length, onUnknown.mock.calls.length]).toEqual([1, 0, 1]);
  });

  it("photoArrangementForm_noCoverChosen_savesNull: an order can be saved before a cover is chosen", async () => {
    renderForm(null);
    expect(screen.getAllByRole("radio").map((choice) => (choice as HTMLInputElement).checked)).toEqual([false, false, false]);
    fireEvent.click(button("Save"));
    await settle();
    expect(sent()).toEqual([[LISTING_ID, 2, { photoIds: ["A", "B", "C"], coverPhotoId: null }]]);
  });

  it("photoArrangementForm_keyboard_namesEachPhoto: every control is a native one that names its photo and its present place; the form takes the focus when it opens, and Cancel sends nothing", () => {
    const { onCancel } = renderForm();
    const group = screen.getByRole("group", { name: "Cover and order" });
    expect(document.activeElement).toBe(radio("Cover: Living room, photo 1"));
    const names = [...group.querySelectorAll<HTMLElement>("input, button")].map((control) => [control.tagName, control.getAttribute("aria-label"), control.tabIndex]);
    expect(names).toEqual(
      ["Living room, photo 1", "Kitchen, photo 2", "Balcony, photo 3"].flatMap((name) => [
        ["INPUT", `Cover: ${name}`, 0],
        ["BUTTON", `Move up: ${name}`, 0],
        ["BUTTON", `Move down: ${name}`, 0],
      ]),
    );
    // What is read on the screen starts the name.
    expect(within(group).getAllByText("Move up")).toHaveLength(3);
    expect(within(group).getAllByText("Cover")).toHaveLength(3);
    // One choice for the whole list.
    expect(new Set(screen.getAllByRole("radio").map((choice) => (choice as HTMLInputElement).name)).size).toBe(1);
    fireEvent.click(button("Cancel"));
    expect([onCancel.mock.calls.length, sent().length]).toEqual([1, 0]);
  });
});
