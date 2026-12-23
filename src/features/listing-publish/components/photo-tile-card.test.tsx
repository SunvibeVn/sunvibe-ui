import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ComponentProps } from "react";
import { describe, expect, it } from "vitest";

import en from "@/i18n/messages/en.json";

import type { PhotoImageState } from "../lib/photo-image-flow";
import type { PhotoTile } from "../lib/photo-model";

import { PhotoTileCard } from "./photo-tile-card";

const TILE: PhotoTile = {
  photoId: "01JP000000000000000000000A",
  number: 3,
  labelKey: "photos.labels.LIVING_ROOM",
  caption: "Phòng khách",
  capturedOn: "Dec 21, 2026",
  photographer: { key: "photos.photographer", values: { name: "Nguyễn Văn A" } },
  statusKey: "photos.statuses.READY",
  noteKey: null,
  cover: false,
  notCovered: false,
  hasContent: true,
  showable: true,
};
const READY: PhotoImageState = { kind: "ready", url: "blob:1" };

function show(props: Partial<ComponentProps<typeof PhotoTileCard>> = {}) {
  const view = render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <ul>
        <PhotoTileCard tile={TILE} image={READY} {...props} />
      </ul>
    </NextIntlClientProvider>,
  );
  return { tile: screen.getByRole("listitem"), unmount: view.unmount };
}
/** The frame of the picture: the one box of the tile with a fixed shape. */
const frames = (tile: HTMLElement) => tile.querySelectorAll('[class*="aspect-"]').length;
const spans = (tile: HTMLElement) => [...tile.querySelectorAll("span")].map((span) => span.textContent);
const lines = (tile: HTMLElement) => [...tile.querySelectorAll("p")].map((line) => line.textContent);

describe("PhotoTileCard (listing-publish E06-S13, spec section 6, S13-AC-9, AC-19)", () => {
  it("photoTileCard_eachImageState_itsText: the picture, an empty frame while it is on its way or the hour's budget is used up, and a sentence when it cannot be shown; a photo that is not ready has no frame", () => {
    const states: [PhotoImageState | null, string | null][] = [
      [null, null],
      [{ kind: "loading" }, null],
      [{ kind: "waiting" }, null],
      // The list says it once above its tiles.
      [{ kind: "budget" }, null],
      [{ kind: "unshowable" }, "This photo cannot be shown."],
      [{ kind: "unavailable" }, "Photos are temporarily unavailable."],
    ];
    for (const [image, sentence] of states) {
      const { tile, unmount } = show({ image });
      expect([within(tile).queryByRole("img"), frames(tile)]).toEqual([null, 1]);
      expect(spans(tile)).toEqual([...(sentence === null ? [] : [sentence]), "Living room", "Ready"]);
      unmount();
    }
    const { tile, unmount } = show();
    expect([within(tile).queryAllByRole("img").length, spans(tile)]).toEqual([1, ["Living room", "Ready"]]);
    unmount();

    const checked = show({ tile: { ...TILE, showable: false, statusKey: "photos.statuses.RECEIVED", noteKey: "photos.notes.checking" }, image: null });
    expect([frames(checked.tile), within(checked.tile).queryByRole("img")]).toEqual([0, null]);
    expect(lines(checked.tile)).toEqual(["The file is being checked.", "Phòng khách", "Taken on Dec 21, 2026", "Photographer: Nguyễn Văn A"]);
  });

  it("photoTileCard_image_altIsSpaceAndNumberNoLink: the picture is the page's own copy, named by its space and number and not by the caption; no link leads to it", () => {
    const { tile } = show();
    const picture = within(tile).getByRole("img", { name: "Living room, photo 3" });
    expect(picture.getAttribute("src")).toBe("blob:1");
    expect(within(tile).queryByRole("link")).toBeNull();
    expect(picture.closest("a, button")).toBeNull();
  });

  it("photoTileCard_coverAndNotCovered_marks: the cover and a photo the consent does not cover now carry their mark after the status, as words and in no colour of success", () => {
    const { tile } = show({ tile: { ...TILE, cover: true, notCovered: true } });
    expect(spans(tile)).toEqual(["Living room", "Ready", "Cover", "Not covered by the consent now"]);
    expect(tile.innerHTML).not.toContain("success");
  });
});
